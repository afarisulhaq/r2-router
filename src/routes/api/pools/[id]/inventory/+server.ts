import { error, json } from '@sveltejs/kit';
import { and, asc, eq, notInArray, sql } from 'drizzle-orm';
import { r2Request } from '$lib/server/r2';
import { connectionFor } from '$lib/server/pool-connection';
import { inventoryStep } from '$lib/server/pool-inventory';
import { authorizePool } from '$lib/server/pool-access';
import { env } from '$lib/server/security';
import { asList, parseXml, validateKey } from '$lib/server/storage';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async event => {
  await authorizePool(event);
  const settings = env(event), { drizzle: db, schema } = settings;
  const id = event.params.id, scans = schema.storagePoolScans, candidates = schema.storagePoolCandidates;
  const [count] = await db.select({ total: sql<number>`CAST(COUNT(*) AS INTEGER)` }).from(scans)
    .where(and(eq(scans.poolId, id), eq(scans.done, settings.dialect === 'postgres' ? 0 : false)));
  const unfinished = Number(count?.total ?? 0);
  const conflicts = unfinished ? [] : await db.select({
    object_key: candidates.objectKey, connection_id: candidates.connectionId,
    name: schema.connections.name, account_id: schema.connections.accountId, size_bytes: candidates.sizeBytes
  }).from(candidates).innerJoin(schema.connections, eq(schema.connections.id, candidates.connectionId))
    .where(and(eq(candidates.poolId, id),
      sql`EXISTS (SELECT 1 FROM ${candidates} other WHERE other.pool_id = ${id} AND other.object_key = ${candidates.objectKey} AND other.connection_id <> ${candidates.connectionId})`,
      sql`NOT EXISTS (SELECT 1 FROM ${schema.storagePoolObjects} o WHERE o.pool_id = ${id} AND o.object_key = ${candidates.objectKey})`))
    .orderBy(asc(candidates.objectKey), asc(candidates.connectionId)).limit(200);
  return json({ unfinished, conflicts });
};

export const POST: RequestHandler = async event => {
  const settings = env(event), { drizzle: db, schema } = settings;
  const id = event.params.id;
  const pools = schema.storagePools, members = schema.storagePoolMembers, scans = schema.storagePoolScans;
  const candidates = schema.storagePoolCandidates, objects = schema.storagePoolObjects;
  const { action, key, connectionId } = await event.request.json() as { action?: string; key?: unknown; connectionId?: unknown };
  // Memindai bisa oleh member yang punya akses bucket; memilih sumber objek bentrok hanya owner.
  await authorizePool(event, action === 'resolve' ? 'owner' : 'member');
  const doneValue = settings.dialect === 'postgres' ? 1 : true;
  const pendingValue = settings.dialect === 'postgres' ? 0 : false;

  if (action === 'resolve') {
    validateKey(key);
    if (typeof connectionId !== 'string') throw error(400, 'Bucket sumber tidak valid.');
    const [busy] = await db.select({ id: scans.poolId }).from(scans)
      .where(and(eq(scans.poolId, id), eq(scans.done, pendingValue))).limit(1);
    if (busy) throw error(409, 'Selesaikan pemindaian terlebih dahulu.');
    const [candidate] = await db.select().from(candidates)
      .where(and(eq(candidates.poolId, id), eq(candidates.objectKey, key), eq(candidates.connectionId, connectionId))).limit(1);
    if (!candidate) throw error(404, 'Sumber objek tidak ditemukan.');
    const head = await r2Request(await connectionFor(settings, connectionId), settings.ENCRYPTION_KEY, 'HEAD', key);
    if (!head.ok || !candidate.etag || head.headers.get('etag') !== candidate.etag || Number(head.headers.get('content-length')) !== candidate.sizeBytes) {
      throw error(409, 'Objek sumber berubah. Pindai ulang bucket.');
    }
    const eligible = db.select({
      poolId: candidates.poolId, objectKey: candidates.objectKey, connectionId: candidates.connectionId,
      sizeBytes: candidates.sizeBytes, etag: candidates.etag, modifiedAt: candidates.modifiedAt,
      uploadId: sql<null>`NULL`, state: sql<string>`'ready'`
    }).from(candidates).where(and(eq(candidates.poolId, id), eq(candidates.objectKey, key), eq(candidates.connectionId, connectionId),
      eq(candidates.etag, candidate.etag), eq(candidates.sizeBytes, candidate.sizeBytes),
      sql`NOT EXISTS (SELECT 1 FROM ${scans} WHERE ${scans.poolId} = ${id} AND ${scans.done} = 0)`));
    const [saved] = await db.insert(objects).select(eligible).onConflictDoNothing().returning({ key: objects.objectKey });
    if (!saved) throw error(409, 'Key sudah terdaftar atau sumber berubah.');
    return json({ ok: true });
  }

  if (action !== 'start' && action !== 'continue') throw error(400, 'Aksi inventaris tidak valid.');
  return json(await inventoryStep(settings, id, action));
};