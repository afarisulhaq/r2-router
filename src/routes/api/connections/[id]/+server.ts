import { error, json } from '@sveltejs/kit';
import { and, eq, ne } from 'drizzle-orm';
import { audit } from '$lib/server/audit';
import { authorizeConnectionOwner } from '$lib/server/access';
import { deletePhysicalBucket } from '$lib/server/cloudflare';

import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = async event => {
  const { user, settings, connection } = await authorizeConnectionOwner(event);
  const input = await event.request.json().catch(() => ({})) as {
    physical?: boolean; confirmation?: string;
  };
  const db = settings.drizzle;
  const { connections, storagePoolMembers, storagePools, storagePoolObjects, storagePoolScans, storagePoolCandidates, administrativeAudit } = settings.schema;
  const memberships = await db.select({ poolId: storagePoolMembers.poolId, teamId: storagePools.teamId }).from(storagePoolMembers)
    .innerJoin(storagePools, eq(storagePools.id, storagePoolMembers.poolId))
    .where(eq(storagePoolMembers.connectionId, connection.id)) as { poolId: string; teamId: string | null }[];
  if (memberships.some(item => !item.teamId)) throw error(409, 'Bucket masih menjadi anggota Storage Pool.');
  for (const { poolId } of memberships) {
    const [stored] = await db.select({ key: storagePoolObjects.objectKey }).from(storagePoolObjects)
      .where(and(eq(storagePoolObjects.poolId, poolId), eq(storagePoolObjects.connectionId, connection.id), ne(storagePoolObjects.state, 'deleted'))).limit(1);
    if (stored) throw error(409, 'Bucket masih menyimpan objek dari pool "semua akun". Hapus objeknya terlebih dahulu.');
  }

  if (input.physical) {
    if (input.confirmation !== connection.bucket) throw error(400, 'Nama bucket tidak cocok.');
    await deletePhysicalBucket(connection, settings.ENCRYPTION_KEY);
  }

  await db.batch([
    ...memberships.flatMap(({ poolId }) => [
      db.delete(storagePoolObjects).where(and(eq(storagePoolObjects.poolId, poolId), eq(storagePoolObjects.connectionId, connection.id))),
      db.delete(storagePoolCandidates).where(and(eq(storagePoolCandidates.poolId, poolId), eq(storagePoolCandidates.connectionId, connection.id))),
      db.delete(storagePoolScans).where(and(eq(storagePoolScans.poolId, poolId), eq(storagePoolScans.connectionId, connection.id))),
      db.delete(storagePoolMembers).where(and(eq(storagePoolMembers.poolId, poolId), eq(storagePoolMembers.connectionId, connection.id)))
    ]),
    db.delete(connections).where(eq(connections.id, connection.id)),
    audit(db, { administrativeAudit }, user.id, 'connection.deleted', connection.id, {
      name: connection.name, bucket: connection.bucket, physical: Boolean(input.physical)
    })
  ]);
  return json({ ok: true });
};

export const PATCH: RequestHandler = async event => {
  const { user, settings, connection } = await authorizeConnectionOwner(event);
  const db = settings.drizzle;
  const { connections, administrativeAudit, activity } = settings.schema;
  const input = await event.request.json() as { name?: string; maxFileBytes?: number; capacityWarningBytes?: number };
  const name = typeof input.name === 'string' ? input.name.trim() : connection.name;
  const values = [input.maxFileBytes, input.capacityWarningBytes];
  if (!name || name.length > 100 || values.some(value => typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)) {
    throw error(400, 'Nama atau limit koneksi tidak valid.');
  }
  const createdAt = new Date().toISOString();
  const changes = { name, maxFileBytes: input.maxFileBytes, capacityWarningBytes: input.capacityWarningBytes };
  await db.batch([
    db.update(connections).set(changes).where(eq(connections.id, connection.id)),
    audit(db, { administrativeAudit }, user.id, 'connection.updated', connection.id, changes)
  ]);
  await db.insert(activity).values({
    id: crypto.randomUUID(), connectionId: connection.id, action: 'limits.updated', objectKey: null,
    detail: JSON.stringify(changes), createdAt, actorId: user.id
  });
  return json({ ok: true });
};
