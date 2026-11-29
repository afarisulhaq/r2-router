import { error, isHttpError } from '@sveltejs/kit';
import { r2Request } from '$lib/server/r2';
import { withQuotaMutation } from '$lib/server/quota';
import { authorizeConnection } from '$lib/server/access';
import { checkFileLimit, readUploadBody, validateKey } from '$lib/server/storage';
import type { RequestHandler } from './$types';
async function setup(event: Parameters<RequestHandler>[0]) {
  return authorizeConnection(event, !['GET', 'HEAD'].includes(event.request.method));
}
async function requestObjects(operation: string, quotaDatabase: { drizzle: any; schema: any } | null, args: Parameters<typeof r2Request>, additionalCommit?: () => any[]) {
  let response: Response;
  try {
    response = quotaDatabase ? await withQuotaMutation(quotaDatabase, args[0].id, args[3] ?? '', args[2] === 'PUT' ? (args[5] as ArrayBuffer).byteLength : null, async () => {
      const value = await r2Request(...args);
      return { value, stored: value.ok, uncertain: value.status >= 500 };
    }, additionalCommit) : await r2Request(...args);
  } catch (cause) {
    if (isHttpError(cause)) throw cause;
    throw error(502, `${operation} gagal karena R2 tidak dapat dihubungi. Coba lagi.`);
  }
  if (response.ok || (args[2] === 'PUT' && response.status === 412)) return response;
  if (response.status === 401 || response.status === 403) {
    throw error(502, `${operation} ditolak oleh R2. Minta admin memeriksa kredensial dan izin koneksi bucket.`);
  }
  if (response.status === 404 && args[2] === 'GET' && args[3]) {
    throw error(404, 'Objek tidak ditemukan di R2. Muat ulang daftar file.');
  }
  if (response.status === 404) {
    throw error(502, `${operation} gagal karena bucket tidak ditemukan di R2. Minta admin memeriksa koneksi bucket.`);
  }
  throw error(502, `${operation} gagal (HTTP ${response.status}). Coba lagi.`);
}
export const GET: RequestHandler = async event => {
  const { settings, connection } = await setup(event);
  const key = event.url.searchParams.get('key');
  if (key !== null) validateKey(key);
  const query = new URLSearchParams({ 'list-type': '2', 'max-keys': '100', delimiter: '/' });
  for (const param of ['prefix', 'continuation-token']) { const value = event.url.searchParams.get(param); if (value) query.set(param, value); }
  const response = await requestObjects(key === null ? 'Memuat daftar file' : 'Unduh file', null, [connection, settings.ENCRYPTION_KEY, 'GET', key ?? '', key === null ? `?${query}` : '']);
  const headers = new Headers();
  headers.set('Content-Type', key === null ? 'application/xml; charset=utf-8' : 'application/octet-stream');
  headers.set('Cache-Control', 'private, no-store');
  if (key !== null) headers.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(key.split('/').pop() || 'download')}`);
  const length = response.headers.get('content-length'); if (length) headers.set('Content-Length', length);
  return new Response(response.body, { headers });
};
export const PUT: RequestHandler = async event => {
  const { settings, connection, user } = await setup(event); const key = event.url.searchParams.get('key');
  validateKey(key);
  const body = await readUploadBody(event.request);
  checkFileLimit(body.byteLength, connection.max_file_bytes);
  const response = await requestObjects('Upload file', settings, [connection, settings.ENCRYPTION_KEY, 'PUT', key, '', body, { 'content-type': event.request.headers.get('content-type') || 'application/octet-stream', 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD', 'if-none-match': '*' }], () => [settings.drizzle.insert(settings.schema.activity).values({ id: crypto.randomUUID(), connectionId: connection.id, action: 'object.uploaded', objectKey: key, detail: String(body.byteLength), createdAt: new Date().toISOString(), actorId: user.id })]);
  if (response.status === 412) throw error(409, 'Objek dengan nama ini sudah ada. Ganti nama file sebelum mengunggah.');
  return new Response(null, { status: 204 });
};
export const DELETE: RequestHandler = async event => {
  const { settings, connection, user } = await setup(event); const key = event.url.searchParams.get('key');
  validateKey(key);
  await requestObjects('Hapus objek', settings, [connection, settings.ENCRYPTION_KEY, 'DELETE', key], () => [settings.drizzle.insert(settings.schema.activity).values({ id: crypto.randomUUID(), connectionId: connection.id, action: 'object.deleted', objectKey: key, detail: null, createdAt: new Date().toISOString(), actorId: user.id })]);
  return new Response(null, { status: 204 });
};
