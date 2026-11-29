import { error, isHttpError } from '@sveltejs/kit';
import { withQuotaMutation } from './quota';
import { r2Request, type Connection } from './r2';
import { checkFileLimit, parseXml } from './storage';

export async function copyObject(quotaDatabase: { drizzle: any; schema: any }, secret: string, connection: Connection, actorId: string, source: string, destination: string) {
  if (source === destination) throw error(400, 'Nama sumber dan tujuan harus berbeda.');

  let info: Response;
  try {
    info = await r2Request(connection, secret, 'HEAD', source);
  } catch {
    throw error(502, 'R2 tidak dapat dihubungi untuk memeriksa objek sumber.');
  }
  if (info.status === 404) throw error(404, 'Objek sumber tidak ditemukan.');
  if (!info.ok) throw error(502, 'R2 tidak mengizinkan akses ke objek sumber.');
  const length = info.headers.get('content-length');
  const etag = info.headers.get('etag');
  if (length === null || !etag) throw error(502, 'Ukuran atau versi objek sumber tidak tersedia.');
  const bytes = Number(length);
  checkFileLimit(bytes, connection.max_file_bytes);
  const copySource = [connection.bucket, ...source.split('/')].map(encodeURIComponent).join('/');

  const result = await withQuotaMutation(quotaDatabase, connection.id, destination, bytes, async () => {
    const response = await r2Request(connection, secret, 'PUT', destination, '', null, {
      'x-amz-copy-source': '/' + copySource,
      'x-amz-copy-source-if-match': etag,
      'cf-copy-destination-if-none-match': '*'
    });
    const body = await response.text();
    const copied = response.ok && Boolean(parseXml(body).CopyObjectResult?.ETag);
    return { value: { copied, status: response.status, body }, stored: copied, uncertain: response.status >= 500 || (response.ok && !copied) };
  }, () => [quotaDatabase.drizzle.insert(quotaDatabase.schema.activity).values({ id: crypto.randomUUID(), connectionId: connection.id, action: 'object.copied', objectKey: destination, detail: source, createdAt: new Date().toISOString(), actorId })]).catch(cause => {
    if (isHttpError(cause)) throw cause;
    throw error(502, 'Hasil salinan tidak dapat dipastikan. Periksa objek tujuan sebelum mencoba lagi.');
  });
  if (result.status === 412) throw error(409, 'Tujuan sudah ada atau sumber berubah. Muat ulang daftar dan periksa kedua objek.');
  if (!result.copied) throw error(502, 'R2 tidak mengonfirmasi salinan. Periksa objek tujuan sebelum mencoba lagi.');
  return result.body;
}
