import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { Connection } from './r2';

export async function connectionFor(database: any, id: string): Promise<Connection> {
  const { drizzle: db, schema } = database;
  const c = schema.connections;
  const [row] = await db.select({
    id: c.id, name: c.name, account_id: c.accountId, bucket: c.bucket, jurisdiction: c.jurisdiction,
    access_key_cipher: c.accessKeyCipher, secret_key_cipher: c.secretKeyCipher, created_at: c.createdAt,
    max_file_bytes: c.maxFileBytes, quota_bytes: c.quotaBytes, quota_objects: c.quotaObjects,
    quota_daily_writes: c.quotaDailyWrites
  }).from(c).where(eq(c.id, id)).limit(1);
  if (!row) throw error(404, 'Koneksi tidak ditemukan.');
  return row as Connection;
}
