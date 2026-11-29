import { and, eq } from 'drizzle-orm';
import { error, json } from '@sveltejs/kit';
import { r2Request } from '$lib/server/r2';
import { withQuotaMutation } from '$lib/server/quota';
import { authorizeConnection } from '$lib/server/access';
import { asList, checkFileLimit, parseXml, readUploadBody, validateKey } from '$lib/server/storage';
import type { RequestHandler } from './$types';

interface Upload { id: string; connectionId: string; objectKey: string; sizeBytes: number; partSize: number; status: string; source: string }
async function setup(event: Parameters<RequestHandler>[0]) {
  const access = await authorizeConnection(event, event.request.method !== 'GET');
  const key = event.url.searchParams.get('key');
  validateKey(key);
  return { ...access, key };
}
async function uploadSession(event: Parameters<RequestHandler>[0], settings: Awaited<ReturnType<typeof setup>>['settings'], key: string, includeGateway = false) {
  const id = event.url.searchParams.get('uploadId');
  if (!id || id.length > 2048) throw error(400, 'ID upload tidak valid.');
  const { uploadSessions } = settings.schema;
  const filters = [eq(uploadSessions.id, id), eq(uploadSessions.connectionId, event.params.id), eq(uploadSessions.objectKey, key), eq(uploadSessions.status, 'uploading')];
  if (!includeGateway) filters.push(eq(uploadSessions.source, 'app'));
  const [upload] = await settings.drizzle.select().from(uploadSessions).where(and(...filters)).limit(1);
  if (!upload) throw error(404, 'Sesi upload tidak ditemukan atau sudah selesai. Mulai upload baru.');
  return upload as Upload;
}
function r2Error(status: number): never {
  if (status === 412) throw error(409, 'Objek dengan nama ini sudah ada. Ganti nama file sebelum mengunggah.');
  if (status === 404) throw error(404, 'Upload sudah tidak tersedia di R2. Mulai upload baru.');
  throw error(502, `R2 menolak operasi multipart (HTTP ${status}).`);
}
export const POST: RequestHandler = async event => {
  const { settings, connection, key, user } = await setup(event);
  const db = settings.drizzle, { uploadSessions, uploadParts, activity } = settings.schema;
  if (!event.url.searchParams.get('uploadId')) {
    const input = await event.request.json() as { size: number; partSize: number; contentType?: string };
    checkFileLimit(input.size, connection.max_file_bytes);
    if (input.size === 0 || !Number.isSafeInteger(input.partSize) || input.partSize < 5 * 1024 * 1024 || input.partSize > 16 * 1024 * 1024 || Math.ceil(input.size / input.partSize) > 10000) throw error(400, 'Ukuran bagian atau file multipart tidak valid.');
    const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'POST', key, '?uploads=', null, { 'content-type': typeof input.contentType === 'string' ? input.contentType : 'application/octet-stream' });
    if (!response.ok) r2Error(response.status);
    const id = parseXml(await response.text()).InitiateMultipartUploadResult?.UploadId;
    if (typeof id !== 'string' || !id) throw error(502, 'ID upload tidak tersedia dari R2.');
    try {
      await db.insert(uploadSessions).values({ id, connectionId: connection.id, objectKey: key, sizeBytes: input.size, partSize: input.partSize, createdAt: new Date().toISOString() });
    } catch (cause) {
      await r2Request(connection, settings.ENCRYPTION_KEY, 'DELETE', key, `?${new URLSearchParams({ uploadId: id })}`).catch(() => {});
      throw cause;
    }
    return json({ uploadId: id });
  }
  const upload = await uploadSession(event, settings, key);
  checkFileLimit(upload.sizeBytes, connection.max_file_bytes);
  const input = await event.request.json() as { parts?: { number: number; etag: string }[] };
  if (!Array.isArray(input.parts) || input.parts.length !== Math.ceil(upload.sizeBytes / upload.partSize) || input.parts.some((part, i) => !part || part.number !== i + 1 || typeof part.etag !== 'string' || !/^"?[a-fA-F0-9]{32}"?$/.test(part.etag))) throw error(400, 'Daftar bagian upload tidak valid.');
  const xml = `<CompleteMultipartUpload>${input.parts.map(part => `<Part><PartNumber>${part.number}</PartNumber><ETag>${part.etag.replaceAll('"', '&quot;')}</ETag></Part>`).join('')}</CompleteMultipartUpload>`;
  const result = await withQuotaMutation(settings, connection.id, key, upload.sizeBytes, async () => {
    const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'POST', key, `?${new URLSearchParams({ uploadId: upload.id })}`, xml, { 'content-type': 'application/xml', 'if-none-match': '*' });
    const text = await response.text();
    const stored = response.ok && !parseXml(text).Error;
    return { value: { response, stored }, stored, uncertain: response.status >= 500 || (response.ok && !stored) };
  }, () => [
    db.update(uploadSessions).set({ status: 'completed' }).where(and(eq(uploadSessions.id, upload.id), eq(uploadSessions.status, 'uploading'))),
    db.insert(activity).values({ id: crypto.randomUUID(), connectionId: connection.id, action: 'object.uploaded', objectKey: key, detail: String(upload.sizeBytes), createdAt: new Date().toISOString(), actorId: user.id })
  ]);
  if (!result.response.ok) r2Error(result.response.status);
  if (!result.stored) throw error(502, 'R2 tidak dapat menyelesaikan upload. Periksa objek sebelum mencoba lagi.');
  return json({ ok: true });
};
export const PUT: RequestHandler = async event => {
  const { settings, connection, key } = await setup(event);
  const upload = await uploadSession(event, settings, key);
  checkFileLimit(upload.sizeBytes, connection.max_file_bytes);
  const partNumber = Number(event.url.searchParams.get('partNumber'));
  const partCount = Math.ceil(upload.sizeBytes / upload.partSize);
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > partCount) throw error(400, 'Nomor bagian upload tidak valid.');
  const expected = partNumber === partCount ? upload.sizeBytes - (partCount - 1) * upload.partSize : upload.partSize;
  const body = await readUploadBody(event.request, expected);
  const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'PUT', key, `?${new URLSearchParams({ uploadId: upload.id, partNumber: String(partNumber) })}`, body, { 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD' });
  if (!response.ok) r2Error(response.status);
  const etag = response.headers.get('etag');
  if (!etag) throw error(502, 'R2 tidak mengembalikan ETag.');
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', body)), byte => byte.toString(16).padStart(2, '0')).join('');
  const { uploadParts } = settings.schema;
  await settings.drizzle.insert(uploadParts).values({ uploadId: upload.id, partNumber, sha256, etag, sizeBytes: body.byteLength })
    .onConflictDoUpdate({ target: [uploadParts.uploadId, uploadParts.partNumber], set: { sha256, etag, sizeBytes: body.byteLength } });
  return json({ etag });
};
export const GET: RequestHandler = async event => {
  const { settings, connection, key } = await setup(event);
  const upload = await uploadSession(event, settings, key);
  const parts: { number: number; etag: string; size: number; sha256?: string }[] = [];
  const saved = await settings.drizzle.select({ partNumber: settings.schema.uploadParts.partNumber, etag: settings.schema.uploadParts.etag, sha256: settings.schema.uploadParts.sha256 })
    .from(settings.schema.uploadParts).where(eq(settings.schema.uploadParts.uploadId, upload.id));
  let marker = '';
  for (let page = 0; page < 10; page++) {
    const query = new URLSearchParams({ uploadId: upload.id, 'max-parts': '1000' });
    if (marker) query.set('part-number-marker', marker);
    const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'GET', key, `?${query}`);
    if (!response.ok) r2Error(response.status);
    const result = parseXml(await response.text()).ListPartsResult;
    if (!result) throw error(502, 'Daftar bagian upload tidak valid.');
    for (const part of asList<{ PartNumber: string; ETag: string; Size: string }>(result.Part)) {
      const number = Number(part.PartNumber), size = Number(part.Size);
      if (!Number.isInteger(number) || number < 1 || number > 10000 || !Number.isSafeInteger(size) || size < 0) throw error(502, 'Metadata bagian upload tidak valid.');
      const stored = saved.find((row: { partNumber: number; etag: string; sha256: string }) => row.partNumber === number && row.etag === part.ETag);
      parts.push({ number, etag: part.ETag, size, sha256: stored?.sha256 });
    }
    if (result.IsTruncated !== 'true') return json({ uploadId: upload.id, size: upload.sizeBytes, partSize: upload.partSize, parts });
    marker = result.NextPartNumberMarker;
    if (!marker) throw error(502, 'Cursor bagian upload tidak tersedia.');
  }
  throw error(502, 'Daftar bagian upload terlalu panjang.');
};
export const DELETE: RequestHandler = async event => {
  const { settings, connection, key } = await setup(event);
  const upload = await uploadSession(event, settings, key, true);
  const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'DELETE', key, `?${new URLSearchParams({ uploadId: upload.id })}`);
  if (!response.ok && response.status !== 404) r2Error(response.status);
  try {
    await settings.drizzle.update(settings.schema.uploadSessions).set({ status: 'aborted' })
      .where(and(eq(settings.schema.uploadSessions.id, upload.id), eq(settings.schema.uploadSessions.status, 'uploading')));
  } catch (cause) {
    await settings.drizzle.update(settings.schema.uploadSessions).set({ status: 'abort_uncertain' })
      .where(and(eq(settings.schema.uploadSessions.id, upload.id), eq(settings.schema.uploadSessions.status, 'uploading'))).catch(() => {});
    throw cause;
  }
  return new Response(null, { status: 204 });
};
