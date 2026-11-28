import { error, json } from '@sveltejs/kit';
import { audit } from '$lib/server/audit';
import { authorizeConnection } from '$lib/server/access';
import { quotaEnabled, rethrowQuotaAlias } from '$lib/server/quota';
import { r2Request, getConnection } from '$lib/server/r2';
import { requireAdmin, env } from '$lib/server/security';
import { activity, asList, parseXml } from '$lib/server/storage';
import type { RequestHandler } from './$types';

async function readQuota(db: D1Database, id: string) {
  return db.prepare(`
    SELECT c.quota_bytes AS byteLimit, c.quota_objects AS objectLimit, c.quota_daily_writes AS dailyLimit,
      q.bytes, q.objects, q.reconciled_at AS reconciledAt,
      q.scan_id IS NOT NULL AS scanning, q.generation IS NOT NULL AND NOT q.dirty AS ready,
      COALESCE(d.writes, 0) AS uploadedToday
    FROM connections c LEFT JOIN quota_state q ON q.connection_id = c.id
    LEFT JOIN quota_daily d ON d.connection_id = c.id AND d.day = ?
    WHERE c.id = ?
  `).bind(new Date().toISOString().slice(0, 10), id).first();
}

export const GET: RequestHandler = async event => {
  const { settings, connection } = await authorizeConnection(event);
  return json(await readQuota(settings.DB, connection.id));
};

export const PATCH: RequestHandler = async event => {
  const admin = await requireAdmin(event);
  const { DB: db } = env(event);
  const connection = await getConnection(db, event.params.id);
  const { byteLimit, objectLimit, dailyLimit } = await event.request.json() as Record<string, unknown>;
  if ([byteLimit, objectLimit, dailyLimit].some(value => typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)) {
    throw error(400, 'Batas kuota harus bilangan bulat nonnegatif. Gunakan 0 untuk tanpa batas.');
  }
  await db.batch([
    db.prepare(`UPDATE quota_state SET dirty = 1 WHERE connection_id = ? AND EXISTS (
      SELECT 1 FROM connections WHERE id = ? AND quota_bytes = 0 AND quota_objects = 0 AND quota_daily_writes = 0
    ) AND (? > 0 OR ? > 0 OR ? > 0)`).bind(connection.id, connection.id, byteLimit, objectLimit, dailyLimit),
    db.prepare('UPDATE connections SET quota_bytes = ?, quota_objects = ?, quota_daily_writes = ? WHERE id = ?')
      .bind(byteLimit, objectLimit, dailyLimit, connection.id),
    audit(db, admin.id, 'connection.quota_updated', connection.id, { byteLimit, objectLimit, dailyLimit })
  ]).catch(rethrowQuotaAlias);
  await activity(db, connection.id, 'limits.updated', undefined, JSON.stringify({ byteLimit, objectLimit, dailyLimit }));
  return json(await readQuota(db, connection.id));
};

export const POST: RequestHandler = async event => {
  await requireAdmin(event);
  const settings = env(event);
  const db = settings.DB;
  const connection = await getConnection(db, event.params.id);
  if (!quotaEnabled(connection)) throw error(400, 'Aktifkan salah satu kuota bucket sebelum rekonsiliasi.');
  const scanId = crypto.randomUUID();
  await db.prepare('INSERT OR IGNORE INTO quota_state (connection_id) VALUES (?)').bind(connection.id).run();
  await db.prepare(`UPDATE quota_state SET scan_id = ?, cursor = NULL WHERE connection_id = ?
    AND scan_id IS NULL AND NOT EXISTS (SELECT 1 FROM quota_reservations WHERE connection_id = ?)`)
    .bind(scanId, connection.id, connection.id).run();
  const scan = await db.prepare('SELECT scan_id, cursor FROM quota_state WHERE connection_id = ?').bind(connection.id)
    .first<{ scan_id: string | null; cursor: string | null }>();
  if (!scan?.scan_id) throw error(409, 'Masih ada perubahan objek yang berjalan. Coba rekonsiliasi lagi setelah operasi selesai.');

  const query = new URLSearchParams({ 'list-type': '2', 'max-keys': '100', 'encoding-type': 'url' });
  if (scan.cursor) query.set('continuation-token', scan.cursor);
  let entries: { key: string; size: number }[];
  let next: string | null;
  try {
    const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'GET', '', '?' + query);
    if (!response.ok) throw new Error();
    const listing = parseXml(await response.text()).ListBucketResult;
    if (!listing || !['true', 'false'].includes(listing.IsTruncated)) throw new Error();
    entries = asList<{ Key: string; Size: string }>(listing.Contents).map(({ Key, Size }) => ({
      key: listing.EncodingType === 'url' ? decodeURIComponent(Key) : Key,
      size: Number(Size)
    }));
    if (entries.some(({ key, size }) => !key || !Number.isSafeInteger(size) || size < 0)) throw new Error();
    next = listing.IsTruncated === 'true' ? listing.NextContinuationToken : null;
    if (listing.IsTruncated === 'true' && (typeof next !== 'string' || !next || scan.cursor === next)) throw new Error();
  } catch {
    throw error(502, 'Daftar R2 gagal dibaca. Lanjutkan atau batalkan rekonsiliasi dan periksa koneksi bucket.');
  }

  const writePage = db.prepare(`INSERT OR IGNORE INTO quota_inventory (connection_id, generation, object_key, bytes)
    SELECT ?, ?, json_extract(value, '$.key'), json_extract(value, '$.size') FROM json_each(?)
    WHERE EXISTS (SELECT 1 FROM quota_state WHERE connection_id = ? AND scan_id = ? AND cursor IS ?)`)
    .bind(connection.id, scan.scan_id, JSON.stringify(entries), connection.id, scan.scan_id, scan.cursor);

  if (next) {
    await db.batch([writePage, db.prepare('UPDATE quota_state SET cursor = ? WHERE connection_id = ? AND scan_id = ? AND cursor IS ?')
      .bind(next, connection.id, scan.scan_id, scan.cursor)]);
  } else {
    await db.batch([
      writePage,
      db.prepare(`UPDATE quota_state SET generation = scan_id, scan_id = NULL, cursor = NULL, dirty = 0, reconciled_at = ?,
        bytes = (SELECT COALESCE(SUM(bytes), 0) FROM quota_inventory WHERE connection_id = ? AND generation = ?),
        objects = (SELECT COUNT(*) FROM quota_inventory WHERE connection_id = ? AND generation = ?)
        WHERE connection_id = ? AND scan_id = ? AND cursor IS ?`)
        .bind(new Date().toISOString(), connection.id, scan.scan_id, connection.id, scan.scan_id, connection.id, scan.scan_id, scan.cursor),
      db.prepare(`DELETE FROM quota_inventory WHERE rowid IN (
        SELECT i.rowid FROM quota_inventory i JOIN quota_state q ON q.connection_id = i.connection_id
        WHERE i.connection_id = ? AND i.generation IS NOT q.generation AND i.generation IS NOT q.scan_id LIMIT 5000
      )`).bind(connection.id)
    ]);
  }
  return json(await readQuota(db, connection.id));
};

export const DELETE: RequestHandler = async event => {
  await requireAdmin(event);
  const db = env(event).DB;
  const { id } = await getConnection(db, event.params.id);
  await db.prepare('UPDATE quota_state SET scan_id = NULL, cursor = NULL WHERE connection_id = ?').bind(id).run();
  return json(await readQuota(db, id));
};
