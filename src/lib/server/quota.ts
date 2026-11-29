import { error } from '@sveltejs/kit';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { dispatchNotification } from './notifications';
export type QuotaConnection = { id: string; quota_bytes?: number; quota_objects?: number; quota_daily_writes?: number };
type QuotaDatabase = { drizzle: any; schema: any; dialect?: 'sqlite' | 'postgres'; DATABASE_URL?: string };
export function rethrowQuotaAlias(cause: unknown): never {
  if (cause instanceof Error && cause.message.includes('R2_QUOTA_ALIAS')) throw error(409, 'Kuota memerlukan satu koneksi untuk bucket fisik ini. Periksa koneksi yang mengarah ke bucket yang sama.');
  throw cause;
}
export function quotaEnabled(connection: QuotaConnection) { return Boolean(connection.quota_bytes || connection.quota_objects || connection.quota_daily_writes); }
async function reserve(database: QuotaDatabase, connectionId: string, key: string, bytes: number | null, replaceExisting = false) {
  const { drizzle: db, schema } = database;
  const { connections, quotaState, quotaInventory, quotaReservations, quotaDaily } = schema;
  const id = crypto.randomUUID(), createdAt = new Date().toISOString(), day = createdAt.slice(0, 10);
  const existingBytes = sql<number>`coalesce((SELECT ${quotaInventory.bytes} FROM ${quotaInventory}
    WHERE ${quotaInventory.connectionId} = ${connections.id}
      AND ${quotaInventory.generation} = ${quotaState.generation}
      AND ${quotaInventory.objectKey} = ${key}), 0)`;
  const existingObject = sql`EXISTS (SELECT 1 FROM ${quotaInventory}
    WHERE ${quotaInventory.connectionId} = ${connections.id}
      AND ${quotaInventory.generation} = ${quotaState.generation}
      AND ${quotaInventory.objectKey} = ${key})`;
  const pendingBytes = replaceExisting && bytes !== null
    ? sql<number>`CASE WHEN ${bytes} > (${existingBytes}) THEN ${bytes} - (${existingBytes}) ELSE 0 END`
    : bytes ?? 0;
  const pendingObjects = bytes === null ? 0 : 1;
  const pendingNewObjects = replaceExisting
    ? sql<number>`CASE WHEN ${existingObject} THEN 0 ELSE 1 END`
    : pendingObjects;
  const reservedBytes = db.select({ value: sql<number>`coalesce(sum(${quotaReservations.bytes}), 0)` }).from(quotaReservations).where(eq(quotaReservations.connectionId, connections.id));
  const reservedObjects = db.select({ value: sql<number>`coalesce(sum(${quotaReservations.objects}), 0)` }).from(quotaReservations).where(and(
    eq(quotaReservations.connectionId, connections.id),
    sql`NOT EXISTS (SELECT 1 FROM ${quotaInventory} WHERE ${quotaInventory.connectionId} = ${connections.id}
      AND ${quotaInventory.generation} = ${quotaState.generation}
      AND ${quotaInventory.objectKey} = ${quotaReservations.objectKey})`
  ));
  const reservedDaily = db.select({ value: sql<number>`count(*)` }).from(quotaReservations).where(and(eq(quotaReservations.connectionId, connections.id), eq(quotaReservations.objects, 1), sql`substr(${quotaReservations.createdAt}, 1, 10) = ${day}`));
  const dailyWrites = db.select({ value: sql<number>`coalesce(max(${quotaDaily.writes}), 0)` }).from(quotaDaily).where(and(eq(quotaDaily.connectionId, connections.id), eq(quotaDaily.day, day)));
  const eligible = db.select({
    id: sql<string>`${id}`, connectionId: connections.id, objectKey: sql<string>`${key}`,
    bytes: sql<number>`${pendingBytes}`, objects: sql<number>`${pendingObjects}`, createdAt: sql<string>`${createdAt}`
  }).from(connections).leftJoin(quotaState, eq(quotaState.connectionId, connections.id)).where(and(
    eq(connections.id, connectionId), sql`${quotaState.scanId} IS NULL`,
    sql`(
      (${connections.quotaBytes} = 0 AND ${connections.quotaObjects} = 0 AND ${connections.quotaDailyWrites} = 0)
      OR (${quotaState.generation} IS NOT NULL AND ${quotaState.dirty} = 0
        AND (${pendingObjects} = 0 OR ${connections.quotaBytes} = 0 OR ${quotaState.bytes} + ${pendingBytes} + (${reservedBytes}) <= ${connections.quotaBytes})
        AND (${pendingObjects} = 0 OR ${connections.quotaObjects} = 0 OR ${quotaState.objects} + ${pendingNewObjects} + (${reservedObjects}) <= ${connections.quotaObjects})
        AND (${connections.quotaDailyWrites} = 0 OR ${pendingObjects} = 0 OR (${dailyWrites}) + (${reservedDaily}) < ${connections.quotaDailyWrites}))
    )`
  ));
  const insert = db.insert(quotaReservations).select(eligible).onConflictDoNothing();
  // Neon HTTP executes batch statements in one transaction. Locking the connection row
  // serializes quota checks so concurrent writers cannot both reserve the same free capacity.
  if (database.dialect === 'postgres' || database.DATABASE_URL) {
    const lock = db.select({ id: connections.id }).from(connections).where(eq(connections.id, connectionId)).for('update');
    await db.batch([lock, insert]);
  } else {
    await insert;
  }
  const [reservation] = await db.select({ id: quotaReservations.id }).from(quotaReservations).where(eq(quotaReservations.id, id)).limit(1);
  if (reservation) return { id, day };
  const [state] = await db.select({
    id: connections.id, generation: quotaState.generation, scanId: quotaState.scanId, dirty: quotaState.dirty,
    reserved: sql<number>`EXISTS (SELECT 1 FROM ${quotaReservations} WHERE ${quotaReservations.connectionId} = ${connections.id} AND ${quotaReservations.objectKey} = ${key})`
  }).from(connections).leftJoin(quotaState, eq(quotaState.connectionId, connections.id)).where(eq(connections.id, connectionId)).limit(1);
  if (!state) throw error(404, 'Koneksi tidak ditemukan.');
  if (state.reserved) throw error(409, 'Objek sedang diubah. Coba lagi setelah operasi selesai.');
  if (state.scanId || !state.generation || state.dirty) throw error(409, 'Kuota bucket perlu direkonsiliasi. Minta admin membuka Pengaturan bucket.');
  throw error(429, 'Kuota penyimpanan, objek, atau unggahan harian bucket sudah tercapai.');
}
async function commit(database: QuotaDatabase, connectionId: string, key: string, bytes: number | null, reservation: { id: string; day: string }, additional: any[] = []) {
  const { drizzle: db, schema } = database;
  const { quotaState, quotaInventory, quotaDaily, quotaReservations } = schema;
  const inventoryRow = db.select({ bytes: quotaInventory.bytes }).from(quotaInventory).where(and(
    eq(quotaInventory.connectionId, connectionId), eq(quotaInventory.generation, quotaState.generation), eq(quotaInventory.objectKey, key)
  )).limit(1);
  const existsInventory = sql`EXISTS (SELECT 1 FROM ${quotaInventory} WHERE ${quotaInventory.connectionId} = ${connectionId} AND ${quotaInventory.generation} = ${quotaState.generation} AND ${quotaInventory.objectKey} = ${key})`;
  const changes = bytes === null ? [
    db.update(quotaState).set({ bytes: sql`${quotaState.bytes} - coalesce((${inventoryRow}), 0)`, objects: sql`${quotaState.objects} - CASE WHEN ${existsInventory} THEN 1 ELSE 0 END` })
      .where(and(eq(quotaState.connectionId, connectionId), sql`${quotaState.generation} IS NOT NULL`)),
    db.delete(quotaInventory).where(and(eq(quotaInventory.connectionId, connectionId), eq(quotaInventory.objectKey, key), sql`${quotaInventory.generation} = (SELECT generation FROM ${quotaState} WHERE ${quotaState.connectionId} = ${connectionId})`))
  ] : [
    db.update(quotaState).set({ bytes: sql`${quotaState.bytes} + ${bytes} - coalesce((${inventoryRow}), 0)`, objects: sql`${quotaState.objects} + CASE WHEN ${existsInventory} THEN 0 ELSE 1 END` })
      .where(and(eq(quotaState.connectionId, connectionId), sql`${quotaState.generation} IS NOT NULL`)),
    db.insert(quotaInventory).select(db.select({
      connectionId: quotaState.connectionId, generation: quotaState.generation,
      objectKey: sql<string>`${key}`, bytes: sql<number>`${bytes}`
    }).from(quotaState).where(and(eq(quotaState.connectionId, connectionId), isNotNull(quotaState.generation))))
      .onConflictDoUpdate({ target: [quotaInventory.connectionId, quotaInventory.generation, quotaInventory.objectKey], set: { bytes } }),
    db.insert(quotaDaily).select(db.select({
      connectionId: quotaState.connectionId, day: sql<string>`${reservation.day}`, writes: sql<number>`1`
    }).from(quotaState).where(and(eq(quotaState.connectionId, connectionId), isNotNull(quotaState.generation))))
      .onConflictDoUpdate({ target: [quotaDaily.connectionId, quotaDaily.day], set: { writes: sql`${quotaDaily.writes} + 1` } })
  ];
  await db.batch([...changes, db.delete(quotaReservations).where(eq(quotaReservations.id, reservation.id)), ...additional]);
}
export async function withQuotaMutation<T>(database: QuotaDatabase, connectionId: string, key: string, bytes: number | null, perform: () => Promise<{ value: T; stored: boolean; uncertain?: boolean }>, additionalCommit?: () => any[], replaceExisting = false): Promise<T> {
  const reservation = await reserve(database, connectionId, key, bytes, replaceExisting);
  const { drizzle: db, schema } = database;
  const release = db.delete(schema.quotaReservations).where(eq(schema.quotaReservations.id, reservation.id));
  const invalidate = () => db.batch([
    db.update(schema.quotaState).set({ dirty: 1 }).where(eq(schema.quotaState.connectionId, connectionId)), release
  ]);
  try {
    const { value, stored, uncertain } = await perform();
    if (stored) await commit(database, connectionId, key, bytes, reservation, additionalCommit?.() ?? []);
    else if (uncertain) { await invalidate(); await dispatchNotification(database, connectionId, 'failure').catch(() => {}); }
    else await db.batch([release]);
    return value;
  } catch (cause) {
    await invalidate();
    await dispatchNotification(database, connectionId, 'failure').catch(() => {});
    throw cause;
  }
}
