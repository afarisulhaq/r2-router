import { error, json } from '@sveltejs/kit';
import { encrypt, env, requireAdmin, requireAuth } from '$lib/server/security';
import { audit } from '$lib/server/audit';
import { rethrowQuotaAlias } from '$lib/server/quota';
import { r2Request } from '$lib/server/r2';
import type { RequestHandler } from './$types';
export const GET: RequestHandler = async event => {
  const user = await requireAuth(event), db = env(event).DB;
  const includeMetrics = event.url.searchParams.get('include') === 'metrics';
  const columns = 'c.id, c.name, c.account_id, c.bucket, c.jurisdiction, c.created_at, c.max_file_bytes, c.capacity_warning_bytes' +
    (includeMetrics ? ', m.object_count, m.storage_bytes, m.updated_at AS metrics_updated_at' : '');
  const metricsJoin = includeMetrics ? 'LEFT JOIN bucket_metrics m ON m.connection_id = c.id' : '';
  const { results } = user.admin
    ? await db.prepare(`SELECT ${columns}, 'write' AS permission FROM connections c ${metricsJoin} ORDER BY c.created_at DESC`).all()
    : await db.prepare(`SELECT ${columns}, a.permission FROM connections c JOIN bucket_access a ON a.connection_id = c.id ${metricsJoin} WHERE a.user_id = ? ORDER BY c.created_at DESC`).bind(user.id).all();
  return json(results);
};
export const POST: RequestHandler = async event => {
  const admin = await requireAdmin(event); const settings = env(event); const input = await event.request.json() as { name: string; accountId: string; bucket: string; jurisdiction?: string; accessKeyId: string; secretAccessKey: string };
  const { name, accountId, bucket, jurisdiction = '', accessKeyId, secretAccessKey } = input;
  if (![name, accountId, bucket, accessKeyId, secretAccessKey].every(x => typeof x === 'string' && x.trim()) || !/^[a-f0-9]{32}$/i.test(accountId) || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || !['', 'eu', 'fedramp'].includes(jurisdiction)) throw error(400, 'Data koneksi tidak valid.');
  const row = { id: crypto.randomUUID(), name: name.trim().slice(0, 100), account_id: accountId.toLowerCase(), bucket, jurisdiction, access_key_cipher: await encrypt(accessKeyId, settings.ENCRYPTION_KEY), secret_key_cipher: await encrypt(secretAccessKey, settings.ENCRYPTION_KEY), created_at: new Date().toISOString() };
  let response: Response;
  try { response = await r2Request(row, settings.ENCRYPTION_KEY, 'GET', '', '?list-type=2&max-keys=1'); } catch { throw error(502, 'Tidak dapat menghubungi R2.'); }
  if (!response.ok) throw error(400, `Koneksi R2 gagal (HTTP ${response.status}). Periksa bucket dan izin token.`);
  await settings.DB.batch([
    settings.DB.prepare('INSERT INTO connections (id, name, account_id, bucket, jurisdiction, access_key_cipher, secret_key_cipher, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(row.id, row.name, row.account_id, row.bucket, row.jurisdiction, row.access_key_cipher, row.secret_key_cipher, row.created_at),
    audit(settings.DB, admin.id, 'connection.created', row.id, { name: row.name, bucket: row.bucket })
  ]).catch(rethrowQuotaAlias);
  return json({ id: row.id }, { status: 201 });
};
