import { error, json } from '@sveltejs/kit';
import { r2Request } from '$lib/server/r2';
import { dispatchNotification } from '$lib/server/notifications';
import { authorizeConnection } from '$lib/server/access';
import { asList, parseXml } from '$lib/server/storage';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async event => {
  const { settings, connection } = await authorizeConnection(event);
  const metrics = await settings.DB.prepare('SELECT * FROM bucket_metrics WHERE connection_id = ?').bind(connection.id).first();
  const { results: recentActivity } = await settings.DB.prepare('SELECT action, object_key, detail, created_at FROM activity WHERE connection_id = ? ORDER BY created_at DESC LIMIT 30').bind(connection.id).all();
  const { results: uploads } = await settings.DB.prepare("SELECT id, object_key, size_bytes, created_at, source FROM upload_sessions WHERE connection_id = ? AND status = 'uploading' ORDER BY created_at DESC LIMIT 30").bind(connection.id).all();
  return json({ metrics, recentActivity, uploads });
};

export const POST: RequestHandler = async event => {
  const { settings, connection } = await authorizeConnection(event);
  await settings.DB.prepare('INSERT OR IGNORE INTO bucket_metrics (connection_id) VALUES (?)').bind(connection.id).run();
  await settings.DB.prepare('UPDATE bucket_metrics SET scanning = 1, scan_count = 0, scan_bytes = 0, cursor = NULL, scan_started_at = ? WHERE connection_id = ? AND scanning = 0').bind(new Date().toISOString(), connection.id).run();
  const state = await settings.DB.prepare('SELECT cursor, scan_started_at FROM bucket_metrics WHERE connection_id = ?').bind(connection.id).first<{ cursor: string | null; scan_started_at: string }>();
  if (!state) throw error(500, 'Tidak dapat memulai pemindaian.');
  const query = new URLSearchParams({ 'list-type': '2', 'max-keys': '1000' });
  if (state.cursor) query.set('continuation-token', state.cursor);
  const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'GET', '', `?${query}`);
  if (!response.ok) throw error(502, `Pemindaian R2 gagal (HTTP ${response.status}). Coba lanjutkan pemindaian.`);
  const result = parseXml(await response.text()).ListBucketResult;
  if (!result) throw error(502, 'Respons pemindaian R2 tidak valid.');
  const objects = asList<{ Size: string }>(result.Contents);
  const size = objects.reduce((total, object) => total + Number(object.Size), 0);
  const next = result.IsTruncated === 'true' ? result.NextContinuationToken : null;
  if (result.IsTruncated === 'true' && !next) throw error(502, 'Cursor pemindaian R2 tidak tersedia.');
  const now = new Date().toISOString();
  await settings.DB.prepare('UPDATE bucket_metrics SET scan_count = scan_count + ?, scan_bytes = scan_bytes + ?, cursor = ?, scanning = ?, object_count = CASE WHEN ? = 0 THEN scan_count + ? ELSE object_count END, storage_bytes = CASE WHEN ? = 0 THEN scan_bytes + ? ELSE storage_bytes END, updated_at = CASE WHEN ? = 0 THEN ? ELSE updated_at END WHERE connection_id = ? AND scanning = 1 AND cursor IS ? AND scan_started_at = ?')
    .bind(objects.length, size, next, next ? 1 : 0, next ? 1 : 0, objects.length, next ? 1 : 0, size, next ? 1 : 0, now, connection.id, state.cursor, state.scan_started_at).run();
  const metrics = await settings.DB.prepare('SELECT * FROM bucket_metrics WHERE connection_id = ?').bind(connection.id)
    .first<{ scanning: number; storage_bytes: number }>();
  const warning = connection.capacity_warning_bytes ?? 0;
  if (metrics && !metrics.scanning && warning > 0 && metrics.storage_bytes >= warning) {
    await dispatchNotification(settings.DB, connection.id, 'capacity').catch(() => {});
  }
  return json({ metrics });
};
