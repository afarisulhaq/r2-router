import { AwsClient } from 'aws4fetch';
import { error } from '@sveltejs/kit';
import type { QuotaConnection } from './quota';
import { decrypt } from './security';
export interface Connection extends QuotaConnection { id: string; name: string; account_id: string; bucket: string; jurisdiction: string; access_key_cipher: string; secret_key_cipher: string; created_at: string; max_file_bytes?: number; capacity_warning_bytes?: number }
export async function getConnection(db: D1Database, id: string) {
  const row = await db.prepare('SELECT * FROM connections WHERE id = ?').bind(id).first<Connection>();
  if (!row) throw error(404, 'Koneksi tidak ditemukan.');
  return row;
}
export async function r2Request(connection: Connection, secret: string, method: string, path = '', query = '', body?: BodyInit | null, headers?: HeadersInit) {
  if (path.split('/').some(segment => segment === '.' || segment === '..')) throw error(400, 'Objek dengan segmen titik tidak didukung oleh aplikasi ini.');
  const client = new AwsClient({ accessKeyId: await decrypt(connection.access_key_cipher, secret), secretAccessKey: await decrypt(connection.secret_key_cipher, secret), service: 's3', region: 'auto', retries: 0 });
  const host = `${connection.account_id}${connection.jurisdiction ? `.${connection.jurisdiction}` : ''}.r2.cloudflarestorage.com`;
  const url = `https://${host}/${encodeURIComponent(connection.bucket)}${path ? '/' + path.split('/').map(encodeURIComponent).join('/') : ''}${query}`;
  return client.fetch(url, { method, headers, body: body ?? undefined, ...(body instanceof ReadableStream ? { duplex: 'half' } : {}) } as RequestInit);
}
