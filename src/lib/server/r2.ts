import { AwsClient } from 'aws4fetch';
import { error } from '@sveltejs/kit';
import type { QuotaConnection } from './quota';
import { decrypt } from './security';
import { eq } from 'drizzle-orm';
export interface Connection extends QuotaConnection { id: string; name: string; account_id: string; bucket: string; jurisdiction: string; access_key_cipher: string; secret_key_cipher: string; created_at: string; max_file_bytes?: number; capacity_warning_bytes?: number }
export async function getConnection(database: { drizzle: any; schema: any }, id: string): Promise<Connection> {
  const { connections } = database.schema;
  const [row] = await database.drizzle.select().from(connections).where(eq(connections.id, id)).limit(1);
  if (!row) throw error(404, 'Koneksi tidak ditemukan.');
  return {
    id: row.id, name: row.name, account_id: row.accountId, bucket: row.bucket, jurisdiction: row.jurisdiction,
    access_key_cipher: row.accessKeyCipher, secret_key_cipher: row.secretKeyCipher, created_at: row.createdAt,
    max_file_bytes: row.maxFileBytes, capacity_warning_bytes: row.capacityWarningBytes,
    quota_bytes: row.quotaBytes, quota_objects: row.quotaObjects, quota_daily_writes: row.quotaDailyWrites
  };
}
export async function r2Request(connection: Connection, secret: string, method: string, path = '', query = '', body?: BodyInit | null, headers?: HeadersInit) {
  if (path.split('/').some(segment => segment === '.' || segment === '..')) throw error(400, 'Objek dengan segmen titik tidak didukung oleh aplikasi ini.');
  const client = new AwsClient({ accessKeyId: await decrypt(connection.access_key_cipher, secret), secretAccessKey: await decrypt(connection.secret_key_cipher, secret), service: 's3', region: 'auto', retries: 0 });
  const host = `${connection.account_id}${connection.jurisdiction ? `.${connection.jurisdiction}` : ''}.r2.cloudflarestorage.com`;
  const url = `https://${host}/${encodeURIComponent(connection.bucket)}${path ? '/' + path.split('/').map(encodeURIComponent).join('/') : ''}${query}`;
  return client.fetch(url, { method, headers, body: body ?? undefined, ...(body instanceof ReadableStream ? { duplex: 'half' } : {}) } as RequestInit);
}
