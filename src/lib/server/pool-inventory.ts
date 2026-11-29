import { error } from '@sveltejs/kit';
import { and, asc, eq, notInArray, sql } from 'drizzle-orm';
import { r2Request } from './r2';
import { asList, parseXml } from './storage';
import { connectionFor } from './pool-connection';

// Satu langkah inventaris pool: "start" membuat ulang pemindaian untuk semua anggota, "continue" memproses satu halaman.
// Dipakai route admin /api/pools/[id]/inventory dan pool "semua akun" milik tim.
export async function inventoryStep(settings: any, id: string, action: 'start' | 'continue'): Promise<{ done: boolean }> {
  const { drizzle: db, schema } = settings;
  const pools = schema.storagePools, members = schema.storagePoolMembers, scans = schema.storagePoolScans;
  const candidates = schema.storagePoolCandidates, objects = schema.storagePoolObjects;
  const doneValue = settings.dialect === 'postgres' ? 1 : true;
  const pendingValue = settings.dialect === 'postgres' ? 0 : false;
  if (action === 'start') {
    const [pool] = await db.select({ id: pools.id }).from(pools).where(eq(pools.id, id)).limit(1);
    if (!pool) throw error(404, 'Pool tidak ditemukan.');
    const scanId = crypto.randomUUID();
    const lock = db.update(pools).set({ placementCursor: sql`${pools.placementCursor}` }).where(eq(pools.id, id));
    const noActiveWrites = sql`NOT EXISTS (SELECT 1 FROM ${objects} WHERE ${objects.poolId} = ${id} AND ${objects.state} NOT IN ('ready', 'deleted'))`;
    const clearCandidates = db.delete(candidates).where(and(eq(candidates.poolId, id), noActiveWrites));
    const clearScans = db.delete(scans).where(and(eq(scans.poolId, id), noActiveWrites));
    const createScans = db.insert(scans).select(db.select({
      poolId: members.poolId, connectionId: members.connectionId, scanId: sql<string>`${scanId}`,
      cursor: sql<string>`''`, done: sql<number>`0`
    }).from(members).where(and(eq(members.poolId, id), noActiveWrites)));
    await db.batch([lock, clearCandidates, clearScans, createScans]);
    const [active] = await db.select({ key: objects.objectKey }).from(objects)
      .where(and(eq(objects.poolId, id), notInArray(objects.state, ['ready', 'deleted']))).limit(1);
    if (active) throw error(409, 'Selesaikan operasi tulis pada pool sebelum memindai ulang.');
  }

  const [scan] = await db.select({
    connectionId: scans.connectionId, cursor: scans.cursor, scanId: scans.scanId
  }).from(scans).where(and(eq(scans.poolId, id), eq(scans.done, pendingValue)))
    .orderBy(asc(scans.connectionId)).limit(1);

  if (scan) {
    const params = new URLSearchParams({ 'list-type': '2', 'max-keys': '98', 'encoding-type': 'url' });
    if (scan.cursor) params.set('continuation-token', scan.cursor);
    const response = await r2Request(await connectionFor(settings, scan.connectionId), settings.ENCRYPTION_KEY, 'GET', '', '?' + params);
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

    const lock = db.update(pools).set({ placementCursor: sql`${pools.placementCursor}` }).where(eq(pools.id, id));
    const updateScan = db.update(scans).set({ cursor: next, done: next ? pendingValue : doneValue })
      .where(and(eq(scans.poolId, id), eq(scans.connectionId, scan.connectionId), eq(scans.cursor, scan.cursor),
        eq(scans.scanId, scan.scanId), eq(scans.done, pendingValue)));
    const insertEntries = entries.map(item => db.insert(candidates).select(db.select({
      poolId: sql<string>`${id}`, connectionId: sql<string>`${scan.connectionId}`,
      objectKey: sql<string>`${item.key}`, sizeBytes: sql<number>`${item.size}`,
      etag: sql<string>`${item.etag}`, modifiedAt: sql<string>`${item.modifiedAt}`
    }).from(scans).where(and(eq(scans.poolId, id), eq(scans.connectionId, scan.connectionId),
      eq(scans.scanId, scan.scanId), eq(scans.cursor, next), eq(scans.done, next ? pendingValue : doneValue)))).onConflictDoNothing());
    await db.batch([lock, updateScan, ...insertEntries]);
  }

  const [unfinishedRow] = await db.select({ id: scans.poolId }).from(scans)
    .where(and(eq(scans.poolId, id), eq(scans.done, pendingValue))).limit(1);
  const unfinished = !!unfinishedRow;
  if (!unfinished) {
    const deleteTombstones = db.delete(objects).where(and(eq(objects.poolId, id), eq(objects.state, 'deleted'),
      sql`NOT EXISTS (SELECT 1 FROM ${scans} WHERE ${scans.poolId} = ${id} AND ${scans.done} = 0)`,
      sql`NOT EXISTS (SELECT 1 FROM ${candidates} WHERE ${candidates.poolId} = ${objects.poolId} AND ${candidates.objectKey} = ${objects.objectKey})`));
    const publish = db.insert(objects).select(db.select({
      poolId: candidates.poolId, objectKey: candidates.objectKey, connectionId: candidates.connectionId,
      sizeBytes: candidates.sizeBytes, etag: candidates.etag, modifiedAt: candidates.modifiedAt,
      uploadId: sql<null>`NULL`, state: sql<string>`'ready'`
    }).from(candidates).where(and(eq(candidates.poolId, id),
      sql`NOT EXISTS (SELECT 1 FROM ${scans} WHERE ${scans.poolId} = ${candidates.poolId} AND ${scans.done} = 0)`,
      sql`NOT EXISTS (SELECT 1 FROM ${candidates} other WHERE other.pool_id = ${candidates.poolId} AND other.object_key = ${candidates.objectKey} AND other.connection_id <> ${candidates.connectionId})`,
      sql`NOT EXISTS (SELECT 1 FROM ${objects} existing WHERE existing.pool_id = ${candidates.poolId} AND existing.object_key = ${candidates.objectKey})`)))
      .onConflictDoNothing();
    const lock = db.update(pools).set({ placementCursor: sql`${pools.placementCursor}` }).where(eq(pools.id, id));
    await db.batch([lock, deleteTombstones, publish]);
  }
  return { done: !unfinished };
}
