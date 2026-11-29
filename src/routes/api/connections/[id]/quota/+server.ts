import { error, json } from '@sveltejs/kit';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { audit } from '$lib/server/audit';
import { authorizeConnection, authorizeConnectionOwner } from '$lib/server/access';
import { quotaEnabled, rethrowQuotaAlias } from '$lib/server/quota';
import { r2Request } from '$lib/server/r2';
import type { env } from '$lib/server/security';
import { asList, parseXml } from '$lib/server/storage';
import type { RequestHandler } from './$types';

async function readQuota(settings: ReturnType<typeof env>, id: string) {
  const { connections, quotaState, quotaDaily } = settings.schema;
  const today = new Date().toISOString().slice(0, 10);
  const [row] = await settings.drizzle.select({
    byteLimit: connections.quotaBytes, objectLimit: connections.quotaObjects, dailyLimit: connections.quotaDailyWrites,
    bytes: quotaState.bytes, objects: quotaState.objects, reconciledAt: quotaState.reconciledAt,
    scanning: sql<boolean>`${quotaState.scanId} IS NOT NULL`,
    ready: sql<boolean>`${quotaState.generation} IS NOT NULL AND ${quotaState.dirty} = 0`,
    uploadedToday: sql<number>`coalesce((SELECT writes FROM ${quotaDaily} WHERE connection_id = ${connections.id} AND day = ${today}), 0)`
  }).from(connections).leftJoin(quotaState, eq(quotaState.connectionId, connections.id))
    .where(eq(connections.id, id)).limit(1);
  return row ?? null;
}

export const GET: RequestHandler = async event => {
  const { settings, connection } = await authorizeConnection(event, false);
  return json(await readQuota(settings, connection.id));
};

export const PATCH: RequestHandler = async event => {
  const { user: admin, settings, connection } = await authorizeConnectionOwner(event);
  const db = settings.drizzle;
  const { connections, quotaState, administrativeAudit, activity } = settings.schema;
  const { byteLimit, objectLimit, dailyLimit } = await event.request.json() as Record<string, unknown>;
  if ([byteLimit, objectLimit, dailyLimit].some(value => typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)) {
    throw error(400, 'Batas kuota harus bilangan bulat nonnegatif. Gunakan 0 untuk tanpa batas.');
  }
  const wasDisabled = !quotaEnabled(connection);
  const willEnable = Boolean(byteLimit || objectLimit || dailyLimit);
  const detail = { byteLimit, objectLimit, dailyLimit }, now = new Date().toISOString();
  const statements = [];
  if (wasDisabled && willEnable) statements.push(db.update(quotaState).set({ dirty: settings.dialect === 'postgres' ? 1 : true }).where(eq(quotaState.connectionId, connection.id)));
  statements.push(
    db.update(connections).set({ quotaBytes: byteLimit as number, quotaObjects: objectLimit as number, quotaDailyWrites: dailyLimit as number }).where(eq(connections.id, connection.id)),
    audit(db, settings.schema, admin.id, 'connection.quota_updated', connection.id, detail),
    db.insert(activity).values({ id: crypto.randomUUID(), connectionId: connection.id, action: 'limits.updated', objectKey: null, detail: JSON.stringify(detail), createdAt: now, actorId: admin.id })
  );
  await db.batch(statements).catch(rethrowQuotaAlias);
  return json(await readQuota(settings, connection.id));
};

export const POST: RequestHandler = async event => {
  const { user: admin, settings, connection } = await authorizeConnectionOwner(event);
  const db = settings.drizzle;
  if (!quotaEnabled(connection)) throw error(400, 'Aktifkan salah satu kuota bucket sebelum rekonsiliasi.');
  const { quotaState, quotaReservations, quotaInventory } = settings.schema;
  const scanId = crypto.randomUUID(), now = new Date().toISOString();
  await db.batch([
    db.insert(quotaState).values({ connectionId: connection.id, dirty: settings.dialect === 'postgres' ? 0 : false, bytes: 0, objects: 0 }).onConflictDoNothing(),
    db.update(quotaState).set({ scanId, cursor: null }).where(and(
      eq(quotaState.connectionId, connection.id), isNull(quotaState.scanId),
      sql`NOT EXISTS (SELECT 1 FROM ${quotaReservations} WHERE ${quotaReservations.connectionId} = ${connection.id})`
    ))
  ]);
  const [scan] = await db.select({ scanId: quotaState.scanId, cursor: quotaState.cursor }).from(quotaState)
    .where(eq(quotaState.connectionId, connection.id)).limit(1);
  if (!scan?.scanId) throw error(409, 'Masih ada perubahan objek yang berjalan. Coba rekonsiliasi lagi setelah operasi selesai.');

  const query = new URLSearchParams({ 'list-type': '2', 'max-keys': '100', 'encoding-type': 'url' });
  if (scan.cursor) query.set('continuation-token', scan.cursor);
  let entries: { key: string; size: number }[], next: string | null;
  try {
    const response = await r2Request(connection, settings.ENCRYPTION_KEY, 'GET', '', '?' + query);
    if (!response.ok) throw new Error();
    const listing = parseXml(await response.text()).ListBucketResult;
    if (!listing || !['true', 'false'].includes(listing.IsTruncated)) throw new Error();
    entries = asList<{ Key: string; Size: string }>(listing.Contents).map(({ Key, Size }) => ({
      key: listing.EncodingType === 'url' ? decodeURIComponent(Key) : Key, size: Number(Size)
    }));
    if (entries.some(({ key, size }) => !key || !Number.isSafeInteger(size) || size < 0)) throw new Error();
    next = listing.IsTruncated === 'true' ? listing.NextContinuationToken : null;
    if (listing.IsTruncated === 'true' && (typeof next !== 'string' || !next || scan.cursor === next)) throw new Error();
  } catch {
    throw error(502, 'Daftar R2 gagal dibaca. Lanjutkan atau batalkan rekonsiliasi dan periksa koneksi bucket.');
  }

  const cursorCondition = scan.cursor === null ? isNull(quotaState.cursor) : eq(quotaState.cursor, scan.cursor);
  const statements = [];
  if (entries.length) statements.push(db.insert(quotaInventory).values(entries.map(({ key, size }) => ({ connectionId: connection.id, generation: scan.scanId!, objectKey: key, bytes: size })).map(row => row)).onConflictDoNothing());
  if (next) {
    statements.push(db.update(quotaState).set({ cursor: next }).where(and(eq(quotaState.connectionId, connection.id), eq(quotaState.scanId, scan.scanId), cursorCondition)));
  } else {
    statements.push(db.update(quotaState).set({
      generation: scan.scanId, scanId: null, cursor: null, dirty: settings.dialect === 'postgres' ? 0 : false, reconciledAt: now,
      bytes: sql`(SELECT coalesce(sum(${quotaInventory.bytes}), 0) FROM ${quotaInventory} WHERE ${quotaInventory.connectionId} = ${connection.id} AND ${quotaInventory.generation} = ${scan.scanId})`,
      objects: sql`(SELECT count(*) FROM ${quotaInventory} WHERE ${quotaInventory.connectionId} = ${connection.id} AND ${quotaInventory.generation} = ${scan.scanId})`
    }).where(and(eq(quotaState.connectionId, connection.id), eq(quotaState.scanId, scan.scanId), cursorCondition)));
    statements.push(db.delete(quotaInventory).where(and(eq(quotaInventory.connectionId, connection.id), sql`EXISTS (SELECT 1 FROM ${quotaState} WHERE ${quotaState.connectionId} = ${connection.id} AND ${quotaState.generation} = ${scan.scanId} AND ${quotaState.scanId} IS NULL)`, sql`${quotaInventory.generation} <> ${scan.scanId}`)));
  }
  await db.batch(statements);
  return json(await readQuota(settings, connection.id));
};

export const DELETE: RequestHandler = async event => {
  const { settings, connection: { id } } = await authorizeConnectionOwner(event);
  const db = settings.drizzle;
  await db.update(settings.schema.quotaState).set({ scanId: null, cursor: null })
    .where(eq(settings.schema.quotaState.connectionId, id));
  return json(await readQuota(settings, id));
};
