import { and, desc, eq, sql } from 'drizzle-orm';
import { error, json } from '@sveltejs/kit';
import { r2Request } from '$lib/server/r2';
import { dispatchNotification } from '$lib/server/notifications';
import { authorizeConnection } from '$lib/server/access';
import { asList, parseXml } from '$lib/server/storage';
import type { RequestHandler } from './$types';

function metricsPayload(row: any) {
  if (!row) return null;
  return { connection_id: row.connectionId, object_count: row.objectCount, storage_bytes: row.storageBytes, cursor: row.cursor, scanning: row.scanning, scan_count: row.scanCount, scan_bytes: row.scanBytes, scan_started_at: row.scanStartedAt, updated_at: row.updatedAt };
}

export const GET: RequestHandler = async event => {
  const { settings, connection } = await authorizeConnection(event, false);
  const { bucketMetrics, activity, uploadSessions } = settings.schema;
  const [metrics] = await settings.drizzle.select().from(bucketMetrics).where(eq(bucketMetrics.connectionId, connection.id)).limit(1);
  const recentActivity = await settings.drizzle.select({
    action: activity.action, object_key: activity.objectKey, detail: activity.detail, created_at: activity.createdAt
  }).from(activity).where(eq(activity.connectionId, connection.id)).orderBy(desc(activity.createdAt)).limit(30);
  const uploads = await settings.drizzle.select({
    id: uploadSessions.id, object_key: uploadSessions.objectKey, size_bytes: uploadSessions.sizeBytes,
    created_at: uploadSessions.createdAt, source: uploadSessions.source
  }).from(uploadSessions).where(and(eq(uploadSessions.connectionId, connection.id), eq(uploadSessions.status, 'uploading')))
    .orderBy(desc(uploadSessions.createdAt)).limit(30);
  return json({ metrics: metricsPayload(metrics), recentActivity, uploads });
};

export const POST: RequestHandler = async event => {
  const { settings, connection } = await authorizeConnection(event, false);
  const db = settings.drizzle, { bucketMetrics } = settings.schema;
  const now = new Date().toISOString();
  await db.insert(bucketMetrics).values({ connectionId: connection.id }).onConflictDoNothing();
  // Claim a fresh scan only when no scan is active. Concurrent requests then
  // continue the same cursor, while the cursor + start timestamp act as CAS.
  await db.update(bucketMetrics).set({
    scanning: settings.dialect === 'postgres' ? 1 : true, scanCount: 0, scanBytes: 0,
    cursor: null, scanStartedAt: now
  }).where(and(eq(bucketMetrics.connectionId, connection.id), sql`${bucketMetrics.scanning} = 0`));
  const [state] = await db.select({ cursor: bucketMetrics.cursor, scanStartedAt: bucketMetrics.scanStartedAt, scanning: bucketMetrics.scanning })
    .from(bucketMetrics).where(eq(bucketMetrics.connectionId, connection.id)).limit(1);
  if (!state?.scanning || !state.scanStartedAt) throw error(500, 'Tidak dapat memulai pemindaian.');

  const query = new URLSearchParams({ 'list-type': '2', 'max-keys': '1000' });
  if (state.cursor) query.set('continuation-token', state.cursor);
  const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'GET', '', `?${query}`);
  if (!response.ok) throw error(502, `Pemindaian R2 gagal (HTTP ${response.status}). Coba lanjutkan pemindaian.`);
  const result = parseXml(await response.text()).ListBucketResult;
  if (!result) throw error(502, 'Respons pemindaian R2 tidak valid.');
  const objects = asList<{ Size: string }>(result.Contents);
  const sizes = objects.map(object => Number(object.Size));
  if (sizes.some(size => !Number.isSafeInteger(size) || size < 0)) throw error(502, 'Ukuran objek pada hasil pemindaian R2 tidak valid.');
  const size = sizes.reduce((total, value) => total + value, 0);
  const next = result.IsTruncated === 'true' ? result.NextContinuationToken : null;
  if (result.IsTruncated === 'true' && (typeof next !== 'string' || !next || next === state.cursor)) throw error(502, 'Cursor pemindaian R2 tidak tersedia atau tidak berubah.');
  const complete = next === null;
  const updated = await db.update(bucketMetrics).set({
    scanCount: sql`${bucketMetrics.scanCount} + ${objects.length}`,
    scanBytes: sql`${bucketMetrics.scanBytes} + ${size}`,
    cursor: next,
    scanning: complete ? (settings.dialect === 'postgres' ? 0 : false) : (settings.dialect === 'postgres' ? 1 : true),
    ...(complete ? {
      objectCount: sql`${bucketMetrics.scanCount} + ${objects.length}`,
      storageBytes: sql`${bucketMetrics.scanBytes} + ${size}`,
      updatedAt: new Date().toISOString()
    } : {})
  }).where(and(
    eq(bucketMetrics.connectionId, connection.id),
    eq(bucketMetrics.scanning, settings.dialect === 'postgres' ? 1 : true),
    state.cursor === null ? sql`${bucketMetrics.cursor} IS NULL` : eq(bucketMetrics.cursor, state.cursor),
    eq(bucketMetrics.scanStartedAt, state.scanStartedAt)
  )).returning({ scanning: bucketMetrics.scanning, storageBytes: bucketMetrics.storageBytes });
  if (!updated.length) throw error(409, 'Pemindaian telah diperbarui oleh request lain. Muat ulang metrik sebelum melanjutkan.');
  const metrics = (await db.select().from(bucketMetrics).where(eq(bucketMetrics.connectionId, connection.id)).limit(1))[0];
  const warning = connection.capacity_warning_bytes ?? 0;
  if (complete && warning > 0 && metrics.storageBytes >= warning) {
    await dispatchNotification(settings, connection.id, 'capacity').catch(() => {});
  }
  return json({ metrics: metricsPayload(metrics) });
};
