import { error, json } from '@sveltejs/kit';
import { r2Request } from '$lib/server/r2';
import { withQuotaMutation } from '$lib/server/quota';
import { authorizeConnection } from '$lib/server/access';
import { activity, asList, checkFileLimit, parseXml, readUploadBody, validateKey } from '$lib/server/storage';
import type { RequestHandler } from './$types';

interface Upload { id: string; connection_id: string; object_key: string; size_bytes: number; part_size: number; status: string }
async function setup(event: Parameters<RequestHandler>[0]) {
  const access = await authorizeConnection(event, event.request.method !== 'GET');
  const key = event.url.searchParams.get('key');
  validateKey(key);
  return { ...access, key };
}
async function uploadSession(event: Parameters<RequestHandler>[0], db: D1Database, key: string, includeGateway = false) {
  const id = event.url.searchParams.get('uploadId');
  if (!id || id.length > 2048) throw error(400, 'ID upload tidak valid.');
  const upload = await db.prepare("SELECT * FROM upload_sessions WHERE id = ? AND connection_id = ? AND object_key = ? AND status = 'uploading'" + (includeGateway ? '' : " AND source = 'app'")).bind(id, event.params.id, key).first<Upload>();
  if (!upload) throw error(404, 'Sesi upload tidak ditemukan atau sudah selesai. Mulai upload baru.');
  return upload;
}
function r2Error(status: number): never {
  if (status === 412) throw error(409, 'Objek dengan nama ini sudah ada. Ganti nama file sebelum mengunggah.');
  if (status === 404) throw error(404, 'Upload sudah tidak tersedia di R2. Mulai upload baru.');
  throw error(502, `R2 menolak operasi multipart (HTTP ${status}).`);
}
export const POST: RequestHandler = async event => {
  const { settings, connection, key, user } = await setup(event);
  if (!event.url.searchParams.get('uploadId')) {
    const input = await event.request.json() as { size: number; partSize: number; contentType?: string };
    checkFileLimit(input.size, connection.max_file_bytes);
    if (input.size === 0 || !Number.isSafeInteger(input.partSize) || input.partSize < 5 * 1024 * 1024 || input.partSize > 16 * 1024 * 1024 || Math.ceil(input.size / input.partSize) > 10000) throw error(400, 'Ukuran bagian atau file multipart tidak valid.');
    const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'POST', key, '?uploads=', null, { 'content-type': typeof input.contentType === 'string' ? input.contentType : 'application/octet-stream' });
    if (!response.ok) r2Error(response.status);
    const id = parseXml(await response.text()).InitiateMultipartUploadResult?.UploadId;
    if (typeof id !== 'string' || !id) throw error(502, 'ID upload tidak tersedia dari R2.');
    try {
      await settings.DB.prepare('INSERT INTO upload_sessions (id, connection_id, object_key, size_bytes, part_size, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, connection.id, key, input.size, input.partSize, new Date().toISOString()).run();
    } catch (e) {
      await r2Request(connection, settings.ENCRYPTION_KEY, 'DELETE', key, `?${new URLSearchParams({ uploadId: id })}`);
      throw e;
    }
    return json({ uploadId: id });
  }
  const upload = await uploadSession(event, settings.DB, key);
  checkFileLimit(upload.size_bytes, connection.max_file_bytes);
  const input = await event.request.json() as { parts?: { number: number; etag: string }[] };
  if (!Array.isArray(input.parts) || input.parts.length !== Math.ceil(upload.size_bytes / upload.part_size) || input.parts.some((part, i) => !part || part.number !== i + 1 || typeof part.etag !== 'string' || !/^"?[a-fA-F0-9]{32}"?$/.test(part.etag))) throw error(400, 'Daftar bagian upload tidak valid.');
  const xml = `<CompleteMultipartUpload>${input.parts.map(part => `<Part><PartNumber>${part.number}</PartNumber><ETag>${part.etag.replaceAll('"', '&quot;')}</ETag></Part>`).join('')}</CompleteMultipartUpload>`;
  const result = await withQuotaMutation(settings.DB, connection.id, key, upload.size_bytes, async () => {
    const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'POST', key, `?${new URLSearchParams({ uploadId: upload.id })}`, xml, { 'content-type': 'application/xml', 'if-none-match': '*' });
    const text = await response.text();
    const stored = response.ok && !parseXml(text).Error;
    return { value: { response, stored }, stored, uncertain: response.status >= 500 || (response.ok && !stored) };
  });
  if (!result.response.ok) r2Error(result.response.status);
  if (!result.stored) throw error(502, 'R2 tidak dapat menyelesaikan upload. Periksa objek sebelum mencoba lagi.');
  await settings.DB.prepare("UPDATE upload_sessions SET status = 'completed' WHERE id = ?").bind(upload.id).run();
  await activity(settings.DB, connection.id, 'object.uploaded', key, String(upload.size_bytes), user.id);
  return json({ ok: true });
};
export const PUT: RequestHandler = async event => {
  const { settings, connection, key } = await setup(event);
  const upload = await uploadSession(event, settings.DB, key);
  checkFileLimit(upload.size_bytes, connection.max_file_bytes);
  const partNumber = Number(event.url.searchParams.get('partNumber'));
  const partCount = Math.ceil(upload.size_bytes / upload.part_size);
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > partCount) throw error(400, 'Nomor bagian upload tidak valid.');
  const expected = partNumber === partCount ? upload.size_bytes - (partCount - 1) * upload.part_size : upload.part_size;
  const body = await readUploadBody(event.request, expected);
  const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'PUT', key, `?${new URLSearchParams({ uploadId: upload.id, partNumber: String(partNumber) })}`, body, { 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD' });
  if (!response.ok) r2Error(response.status);
  const etag = response.headers.get('etag');
  if (!etag) throw error(502, 'R2 tidak mengembalikan ETag.');
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', body)), byte => byte.toString(16).padStart(2, '0')).join('');
  await settings.DB.prepare('INSERT INTO upload_parts (upload_id, part_number, sha256, etag, size_bytes) VALUES (?, ?, ?, ?, ?) ON CONFLICT(upload_id, part_number) DO UPDATE SET sha256 = excluded.sha256, etag = excluded.etag, size_bytes = excluded.size_bytes').bind(upload.id, partNumber, sha256, etag, body.byteLength).run();
  return json({ etag });
};
export const GET: RequestHandler = async event => {
  const { settings, connection, key } = await setup(event);
  const upload = await uploadSession(event, settings.DB, key);
  const parts: { number: number; etag: string; size: number; sha256?: string }[] = [];
  const { results: saved } = await settings.DB.prepare('SELECT part_number, etag, sha256 FROM upload_parts WHERE upload_id = ?').bind(upload.id).all<{ part_number: number; etag: string; sha256: string }>();
  let marker = '';
  for (let page = 0; page < 10; page++) {
    const query = new URLSearchParams({ uploadId: upload.id, 'max-parts': '1000' });
    if (marker) query.set('part-number-marker', marker);
    const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'GET', key, `?${query}`);
    if (!response.ok) r2Error(response.status);
    const result = parseXml(await response.text()).ListPartsResult;
    if (!result) throw error(502, 'Daftar bagian upload tidak valid.');
    for (const part of asList<{ PartNumber: string; ETag: string; Size: string }>(result.Part)) {
      const stored = saved.find(row => row.part_number === Number(part.PartNumber) && row.etag === part.ETag);
      parts.push({ number: Number(part.PartNumber), etag: part.ETag, size: Number(part.Size), sha256: stored?.sha256 });
    }
    if (result.IsTruncated !== 'true') return json({ uploadId: upload.id, size: upload.size_bytes, partSize: upload.part_size, parts });
    marker = result.NextPartNumberMarker;
    if (!marker) throw error(502, 'Cursor bagian upload tidak tersedia.');
  }
  throw error(502, 'Daftar bagian upload terlalu panjang.');
};
export const DELETE: RequestHandler = async event => {
  const { settings, connection, key } = await setup(event);
  const upload = await uploadSession(event, settings.DB, key, true);
  const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'DELETE', key, `?${new URLSearchParams({ uploadId: upload.id })}`);
  if (!response.ok && response.status !== 404) r2Error(response.status);
  await settings.DB.prepare("UPDATE upload_sessions SET status = 'aborted' WHERE id = ?").bind(upload.id).run();
  return new Response(null, { status: 204 });
};
