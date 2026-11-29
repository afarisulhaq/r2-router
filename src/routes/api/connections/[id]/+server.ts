import { error, json } from '@sveltejs/kit';
import { and, eq, ne } from 'drizzle-orm';
import { audit } from '$lib/server/audit';
import { authorizeConnectionOwner } from '$lib/server/access';
import type { RequestHandler } from './$types';
export const DELETE: RequestHandler = async event => {
  const { user, settings, connection } = await authorizeConnectionOwner(event);
  const db = settings.drizzle;
  const { connections, storagePoolMembers, storagePools, storagePoolObjects, storagePoolScans, storagePoolCandidates, administrativeAudit } = settings.schema;
  const memberships = await db.select({ poolId: storagePoolMembers.poolId, teamId: storagePools.teamId }).from(storagePoolMembers)
    .innerJoin(storagePools, eq(storagePools.id, storagePoolMembers.poolId))
    .where(eq(storagePoolMembers.connectionId, connection.id)) as { poolId: string; teamId: string | null }[];
  if (memberships.some(item => !item.teamId)) throw error(409, 'Bucket masih menjadi anggota Storage Pool.');
  // Pool "semua akun" milik tim ikut melepas bucket ini, tetapi hanya bila tidak ada objek pool yang tersimpan di sana.
  for (const { poolId } of memberships) {
    const [stored] = await db.select({ key: storagePoolObjects.objectKey }).from(storagePoolObjects)
      .where(and(eq(storagePoolObjects.poolId, poolId), eq(storagePoolObjects.connectionId, connection.id), ne(storagePoolObjects.state, 'deleted'))).limit(1);
    if (stored) throw error(409, 'Bucket masih menyimpan objek dari pool "semua akun". Hapus objeknya terlebih dahulu.');
  }
  await db.batch([
    ...memberships.flatMap(({ poolId }) => [
      db.delete(storagePoolObjects).where(and(eq(storagePoolObjects.poolId, poolId), eq(storagePoolObjects.connectionId, connection.id))),
      db.delete(storagePoolCandidates).where(and(eq(storagePoolCandidates.poolId, poolId), eq(storagePoolCandidates.connectionId, connection.id))),
      db.delete(storagePoolScans).where(and(eq(storagePoolScans.poolId, poolId), eq(storagePoolScans.connectionId, connection.id))),
      db.delete(storagePoolMembers).where(and(eq(storagePoolMembers.poolId, poolId), eq(storagePoolMembers.connectionId, connection.id)))
    ]),
    db.delete(connections).where(eq(connections.id, connection.id)),
    audit(db, { administrativeAudit }, user.id, 'connection.deleted', connection.id, { name: connection.name, bucket: connection.bucket })
  ]);
  return json({ ok: true });
};
export const PATCH: RequestHandler = async event => {
  const { user, settings, connection } = await authorizeConnectionOwner(event);
  const db = settings.drizzle;
  const { connections, administrativeAudit, activity } = settings.schema;
  const input = await event.request.json() as { maxFileBytes?: number; capacityWarningBytes?: number };
  const values = [input.maxFileBytes, input.capacityWarningBytes];
  if (values.some(value => typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)) throw error(400, 'Limit harus berupa jumlah byte positif atau 0 untuk tanpa batas.');
  const createdAt = new Date().toISOString();
  await db.batch([
    db.update(connections).set({ maxFileBytes: input.maxFileBytes, capacityWarningBytes: input.capacityWarningBytes }).where(eq(connections.id, connection.id)),
    audit(db, { administrativeAudit }, user.id, 'connection.limits_updated', connection.id, input)
  ]);
  await db.insert(activity).values({ id: crypto.randomUUID(), connectionId: connection.id, action: 'limits.updated', objectKey: null, detail: JSON.stringify(input), createdAt, actorId: user.id });
  return json({ ok: true });
};
