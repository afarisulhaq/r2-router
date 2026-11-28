import { error, json } from '@sveltejs/kit';
import { getConnection, r2Request } from '$lib/server/r2';
import { env, requireAdmin } from '$lib/server/security';
import { asList, parseXml, validateKey } from '$lib/server/storage';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async event => {
  await requireAdmin(event);
  const db = env(event).DB;
  const id = event.params.id;
  const unfinished = await db.prepare('SELECT COUNT(*) AS total FROM storage_pool_scans WHERE pool_id = ? AND done = 0').bind(id).first<number>('total');
  const { results: conflicts } = await db.prepare(`SELECT a.object_key, a.connection_id, c.name, c.account_id, a.size_bytes
    FROM storage_pool_candidates a JOIN connections c ON c.id = a.connection_id
    WHERE a.pool_id = ? AND EXISTS (SELECT 1 FROM storage_pool_candidates b
      WHERE b.pool_id = a.pool_id AND b.object_key = a.object_key AND b.connection_id <> a.connection_id)
    AND NOT EXISTS (SELECT 1 FROM storage_pool_objects o WHERE o.pool_id = a.pool_id AND o.object_key = a.object_key)
    ORDER BY a.object_key, a.connection_id LIMIT 200`).bind(id).all();
  return json({ unfinished, conflicts: unfinished ? [] : conflicts });
};

export const POST: RequestHandler = async event => {
  await requireAdmin(event);
  const settings = env(event);
  const db = settings.DB;
  const id = event.params.id;
  const { action, key, connectionId } = await event.request.json() as { action?: string; key?: unknown; connectionId?: unknown };
  if (action === 'resolve') {
    validateKey(key);
    if (typeof connectionId !== 'string') throw error(400, 'Bucket sumber tidak valid.');
    const busy = await db.prepare('SELECT 1 FROM storage_pool_scans WHERE pool_id = ? AND done = 0').bind(id).first();
    if (busy) throw error(409, 'Selesaikan pemindaian terlebih dahulu.');
    const candidate = await db.prepare('SELECT etag, size_bytes FROM storage_pool_candidates WHERE pool_id = ? AND object_key = ? AND connection_id = ?')
      .bind(id, key, connectionId).first<{ etag: string; size_bytes: number }>();
    if (!candidate) throw error(404, 'Sumber objek tidak ditemukan.');
    const head = await r2Request(await getConnection(db, connectionId), settings.ENCRYPTION_KEY, 'HEAD', key);
    if (!head.ok || !candidate.etag || head.headers.get('etag') !== candidate.etag || Number(head.headers.get('content-length')) !== candidate.size_bytes) {
      throw error(409, 'Objek sumber berubah. Pindai ulang bucket.');
    }
    const saved = await db.prepare(`INSERT INTO storage_pool_objects (pool_id, object_key, connection_id, size_bytes, etag, modified_at, state)
      SELECT pool_id, object_key, connection_id, size_bytes, etag, modified_at, 'ready'
      FROM storage_pool_candidates WHERE pool_id = ? AND object_key = ? AND connection_id = ? AND etag = ? AND size_bytes = ?
      ON CONFLICT (pool_id, object_key) DO NOTHING`).bind(id, key, connectionId, candidate.etag, candidate.size_bytes).run();
    if (!saved.meta.changes) throw error(409, 'Key sudah terdaftar atau sumber berubah.');
    return json({ ok: true });
  }
  if (action === 'start') {
    if (!await db.prepare('SELECT id FROM storage_pools WHERE id = ?').bind(id).first()) throw error(404, 'Pool tidak ditemukan.');
    const active = await db.prepare("SELECT 1 FROM storage_pool_objects WHERE pool_id = ? AND state NOT IN ('ready', 'deleted')").bind(id).first();
    if (active) throw error(409, 'Selesaikan operasi tulis pada pool sebelum memindai ulang.');
    const scanId = crypto.randomUUID();
    await db.batch([
      db.prepare('DELETE FROM storage_pool_candidates WHERE pool_id = ?').bind(id),
      db.prepare('DELETE FROM storage_pool_scans WHERE pool_id = ?').bind(id),
      db.prepare('INSERT INTO storage_pool_scans (pool_id, connection_id, scan_id) SELECT pool_id, connection_id, ? FROM storage_pool_members WHERE pool_id = ?').bind(scanId, id)
    ]);
  } else if (action !== 'continue') throw error(400, 'Aksi inventaris tidak valid.');

  const scan = await db.prepare('SELECT connection_id, cursor, scan_id FROM storage_pool_scans WHERE pool_id = ? AND done = 0 ORDER BY connection_id LIMIT 1')
    .bind(id).first<{ connection_id: string; cursor: string; scan_id: string }>();
  if (scan) {
    const params = new URLSearchParams({ 'list-type': '2', 'max-keys': '100', 'encoding-type': 'url' });
    if (scan.cursor) params.set('continuation-token', scan.cursor);
    const response = await r2Request(await getConnection(db, scan.connection_id), settings.ENCRYPTION_KEY, 'GET', '', '?' + params);
    if (!response.ok) throw error(502, 'Daftar objek R2 gagal dibaca.');
    const listing = parseXml(await response.text()).ListBucketResult;
    if (!listing || !['true', 'false'].includes(listing.IsTruncated)) throw error(502, 'Jawaban inventaris R2 tidak valid.');
    const next = listing.IsTruncated === 'true' ? listing.NextContinuationToken : '';
    if (listing.IsTruncated === 'true' && (!next || next === scan.cursor)) throw error(502, 'Token inventaris R2 tidak valid.');
    const entries = asList<{ Key: string; Size: string; ETag: string; LastModified: string }>(listing.Contents).map(item => ({
      key: listing.EncodingType === 'url' ? decodeURIComponent(item.Key) : item.Key,
      size: Number(item.Size), etag: String(item.ETag ?? ''), modifiedAt: String(item.LastModified ?? '')
    })).filter(item => item.key && !item.key.split('/').some(segment => segment === '.' || segment === '..'));
    if (entries.some(item => !Number.isSafeInteger(item.size) || item.size < 0)) throw error(502, 'Ukuran objek R2 tidak valid.');
    await db.batch([
      db.prepare(`INSERT INTO storage_pool_candidates (pool_id, connection_id, object_key, size_bytes, etag, modified_at)
        SELECT ?, ?, json_extract(value, '$.key'), json_extract(value, '$.size'), json_extract(value, '$.etag'), json_extract(value, '$.modifiedAt')
        FROM json_each(?) WHERE EXISTS (SELECT 1 FROM storage_pool_scans WHERE pool_id = ? AND connection_id = ? AND cursor = ? AND scan_id = ? AND done = 0)
        ON CONFLICT (pool_id, object_key, connection_id) DO NOTHING`)
        .bind(id, scan.connection_id, JSON.stringify(entries), id, scan.connection_id, scan.cursor, scan.scan_id),
      db.prepare('UPDATE storage_pool_scans SET cursor = ?, done = ? WHERE pool_id = ? AND connection_id = ? AND cursor = ? AND scan_id = ? AND done = 0')
        .bind(next, next ? 0 : 1, id, scan.connection_id, scan.cursor, scan.scan_id)
    ]);
  }
  const unfinished = await db.prepare('SELECT 1 FROM storage_pool_scans WHERE pool_id = ? AND done = 0').bind(id).first();
  if (!unfinished) {
    await db.batch([
      db.prepare(`DELETE FROM storage_pool_objects WHERE pool_id = ? AND state = 'deleted'
        AND NOT EXISTS (SELECT 1 FROM storage_pool_scans WHERE pool_id = ? AND done = 0)
        AND NOT EXISTS (SELECT 1 FROM storage_pool_candidates a WHERE a.pool_id = storage_pool_objects.pool_id AND a.object_key = storage_pool_objects.object_key)`).bind(id, id),
      db.prepare(`INSERT INTO storage_pool_objects (pool_id, object_key, connection_id, size_bytes, etag, modified_at, state)
      SELECT a.pool_id, a.object_key, a.connection_id, a.size_bytes, a.etag, a.modified_at, 'ready' FROM storage_pool_candidates a
      WHERE a.pool_id = ?
      AND NOT EXISTS (SELECT 1 FROM storage_pool_scans s WHERE s.pool_id = a.pool_id AND s.done = 0)
      AND NOT EXISTS (SELECT 1 FROM storage_pool_candidates b
        WHERE b.pool_id = a.pool_id AND b.object_key = a.object_key AND b.connection_id <> a.connection_id)
      ON CONFLICT (pool_id, object_key) DO NOTHING`).bind(id)
    ]);
  }
  return json({ done: !unfinished });
};
