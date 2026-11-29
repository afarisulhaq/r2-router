import { error } from '@sveltejs/kit';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { audit } from './audit';
import { advanceInventory, isRoutingMethod, type RoutingMethod } from './pool-keys';

type Settings = { drizzle: any; schema: any; dialect: string; ENCRYPTION_KEY: string };
export type PoolInput = { name?: unknown; method?: unknown; members?: unknown };

export const BUCKET_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
export const NAME_MESSAGE = 'Gunakan 3–63 huruf kecil, angka, atau tanda hubung.';

export function physicalBucket(connection: { account_id: string; jurisdiction: string; bucket: string }) {
  return JSON.stringify([connection.account_id, connection.jurisdiction, connection.bucket]);
}

// Akun R2 yang boleh dipilih harus milik team pemilik bucket dan menunjuk bucket fisik yang berbeda-beda.
export async function validateMembers(settings: Settings, teamId: string, ids: string[]) {
  if (ids.length < 1) throw error(400, 'Pilih minimal satu akun R2.');
  const { drizzle: db, schema } = settings;
  const connections = (await db.select({
    id: schema.connections.id, account_id: schema.connections.accountId,
    bucket: schema.connections.bucket, jurisdiction: schema.connections.jurisdiction
  }).from(schema.connections).where(eq(schema.connections.teamId, teamId))) as { id: string; account_id: string; bucket: string; jurisdiction: string }[];
  const selected = connections.filter(connection => ids.includes(connection.id));
  if (selected.length !== ids.length || new Set(selected.map(physicalBucket)).size !== ids.length) {
    throw error(400, 'Pilih akun R2 team yang berbeda dan masih terhubung.');
  }
}

export async function assertNameFree(settings: Settings, name: string, exceptPoolId?: string) {
  const { drizzle: db, schema } = settings;
  const [existing] = await db.select({ id: schema.storagePools.id }).from(schema.storagePools)
    .where(eq(schema.storagePools.name, name)).limit(1);
  if (existing && existing.id !== exceptPoolId) throw error(409, 'Nama bucket sudah digunakan.');
}

// Ubah nama, metode routing, dan/atau akun R2 target. Akun hanya boleh dilepas bila tidak lagi menyimpan objek bucket ini
// (objek tidak dipindah). Akun baru butuh pemindaian inventaris sebelum bucket bisa ditulis lagi.
export async function updatePool(settings: Settings, actorId: string, pool: { id: string; name: string; method: string; teamId: string }, input: PoolInput) {
  const { drizzle: db, schema } = settings;
  const { storagePools, storagePoolMembers, storagePoolObjects, storagePoolScans, storagePoolCandidates, connections } = schema;

  let name = pool.name, method = pool.method as RoutingMethod;
  if (input.name !== undefined) {
    name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!BUCKET_NAME.test(name)) throw error(400, NAME_MESSAGE);
    if (name !== pool.name) await assertNameFree(settings, name, pool.id);
  }
  if (input.method !== undefined) {
    if (!isRoutingMethod(input.method)) throw error(400, 'Metode routing tidak valid.');
    method = input.method;
  }

  const current = (await db.select({ id: storagePoolMembers.connectionId }).from(storagePoolMembers)
    .where(eq(storagePoolMembers.poolId, pool.id)).orderBy(asc(storagePoolMembers.position))) as { id: string }[];
  const currentIds = current.map(row => row.id);
  let finalIds = currentIds;
  let membershipChanged = false;

  const statements: any[] = [];
  if (input.members !== undefined) {
    if (!Array.isArray(input.members) || input.members.some(item => typeof item !== 'string')) throw error(400, 'Daftar akun R2 tidak valid.');
    const requested = [...new Set(input.members as string[])];
    await validateMembers(settings, pool.teamId, requested);
    const removed = currentIds.filter(id => !requested.includes(id));
    const added = requested.filter(id => !currentIds.includes(id));
    if (removed.length) {
      const holding = (await db.select({ id: storagePoolObjects.connectionId, total: sql<number>`CAST(COUNT(*) AS INTEGER)` })
        .from(storagePoolObjects).where(and(eq(storagePoolObjects.poolId, pool.id), inArray(storagePoolObjects.connectionId, removed)))
        .groupBy(storagePoolObjects.connectionId)) as { id: string; total: number }[];
      if (holding.length) {
        const [row] = (await db.select({ name: connections.name }).from(connections).where(eq(connections.id, holding[0].id)).limit(1)) as { name: string }[];
        throw error(409, `Akun ${row?.name ?? 'R2'} masih menyimpan ${holding[0].total} objek bucket ini, jadi belum bisa dilepas.`);
      }
      statements.push(
        db.delete(storagePoolScans).where(and(eq(storagePoolScans.poolId, pool.id), inArray(storagePoolScans.connectionId, removed))),
        db.delete(storagePoolCandidates).where(and(eq(storagePoolCandidates.poolId, pool.id), inArray(storagePoolCandidates.connectionId, removed))),
        db.delete(storagePoolMembers).where(and(eq(storagePoolMembers.poolId, pool.id), inArray(storagePoolMembers.connectionId, removed)))
      );
    }
    // Urutan akun lama dipertahankan (penting untuk Priority); akun baru ditaruh di belakang.
    finalIds = [...currentIds.filter(id => requested.includes(id)), ...added];
    membershipChanged = removed.length > 0 || added.length > 0;
    if (membershipChanged) {
      // Posisi unik per pool: geser dulu ke rentang sementara, lalu tulis posisi akhir.
      statements.push(db.update(storagePoolMembers).set({ position: sql`${storagePoolMembers.position} + 100000` }).where(eq(storagePoolMembers.poolId, pool.id)));
      finalIds.forEach((id, position) => {
        statements.push(added.includes(id)
          ? db.insert(storagePoolMembers).values({ poolId: pool.id, connectionId: id, position })
          : db.update(storagePoolMembers).set({ position }).where(and(eq(storagePoolMembers.poolId, pool.id), eq(storagePoolMembers.connectionId, id))));
      });
    }
  }

  if (name !== pool.name || method !== pool.method) statements.push(db.update(storagePools).set({ name, method }).where(eq(storagePools.id, pool.id)));
  if (!statements.length) return { name, method, members: finalIds.length };
  statements.push(audit(db, schema, actorId, 'bucket.updated', pool.id, { name, method, members: finalIds.length }));
  await db.batch(statements);

  // Akun baru belum punya pemindaian: mulai pemindaian supaya objek lama akun itu ikut terdaftar.
  if (membershipChanged) await advanceInventory(settings, pool.id);
  return { name, method, members: finalIds.length };
}

// Menghapus bucket virtual saja: indeks, akun target, dan API key-nya. Objek di akun R2 tidak disentuh.
export async function deletePool(settings: Settings, actorId: string, pool: { id: string; name: string }) {
  const { drizzle: db, schema } = settings;
  const { storagePools, storagePoolObjects, storagePoolScans, storagePoolCandidates } = schema;
  const [busy] = await db.select({ key: storagePoolObjects.objectKey }).from(storagePoolObjects)
    .where(and(eq(storagePoolObjects.poolId, pool.id), sql`${storagePoolObjects.state} NOT IN ('ready', 'deleted')`)).limit(1);
  if (busy) throw error(409, 'Masih ada upload atau penghapusan yang berjalan di bucket ini. Coba lagi setelah selesai.');
  await db.batch([
    db.delete(storagePoolCandidates).where(eq(storagePoolCandidates.poolId, pool.id)),
    db.delete(storagePoolObjects).where(eq(storagePoolObjects.poolId, pool.id)),
    db.delete(storagePoolScans).where(eq(storagePoolScans.poolId, pool.id)),
    // Akun target dan key ikut terhapus lewat ON DELETE CASCADE.
    db.delete(storagePools).where(eq(storagePools.id, pool.id)),
    audit(db, schema, actorId, 'bucket.deleted', pool.id, { name: pool.name })
  ]);
}
