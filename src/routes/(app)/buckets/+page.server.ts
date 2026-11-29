import { fail, isHttpError } from '@sveltejs/kit';
import { asc, eq, sql } from 'drizzle-orm';
import { loadTeamOptions, resolveActiveTeamId } from '$lib/server/active-team';
import { poolStanding } from '$lib/server/pool-access';
import { advanceInventory, isRoutingMethod, poolInventoryState } from '$lib/server/pool-keys';
import { BUCKET_NAME, NAME_MESSAGE, assertNameFree, physicalBucket, validateMembers } from '$lib/server/pool-manage';
import { env, requireAuth } from '$lib/server/security';
import type { Actions, PageServerLoad } from './$types';

type PoolConnection = { id: string; name: string; bucket: string; account_id: string; jurisdiction: string };

// Virtual bucket milik satu team. Semua member melihat bucket yang boleh diaksesnya; hanya owner yang membuat, mengubah,
// dan menghapus bucket serta memilih akun R2 team sebagai targetnya. Ukuran dan jumlah objek dihitung dari indeks bucket itu sendiri.
export const load: PageServerLoad = async event => {
  const user = await requireAuth(event);
  const { activeTeamId, isOwner } = await event.parent();
  const settings = env(event), { drizzle: db, schema } = settings;
  if (!activeTeamId) return { owner: false, available: [], buckets: [] };
  const [connections, pools, members, totals, keys] = await Promise.all([
    db.select({
      id: schema.connections.id, name: schema.connections.name, bucket: schema.connections.bucket,
      account_id: schema.connections.accountId, jurisdiction: schema.connections.jurisdiction
    }).from(schema.connections).where(eq(schema.connections.teamId, activeTeamId)).orderBy(asc(schema.connections.name), asc(schema.connections.id)),
    db.select({ id: schema.storagePools.id, name: schema.storagePools.name, method: schema.storagePools.method, teamId: schema.storagePools.teamId })
      .from(schema.storagePools).where(eq(schema.storagePools.teamId, activeTeamId)).orderBy(asc(schema.storagePools.name)),
    db.select({ pool_id: schema.storagePoolMembers.poolId, connection_id: schema.storagePoolMembers.connectionId })
      .from(schema.storagePoolMembers).orderBy(asc(schema.storagePoolMembers.position)),
    db.select({
      pool_id: schema.storagePoolObjects.poolId,
      objects: sql<number>`CAST(COUNT(*) AS INTEGER)`,
      bytes: sql<number>`CAST(COALESCE(SUM(${schema.storagePoolObjects.sizeBytes}), 0) AS INTEGER)`
    }).from(schema.storagePoolObjects).where(eq(schema.storagePoolObjects.state, 'ready')).groupBy(schema.storagePoolObjects.poolId),
    db.select({ pool_id: schema.storagePoolKeys.poolId }).from(schema.storagePoolKeys).where(eq(schema.storagePoolKeys.revoked, settings.dialect === 'postgres' ? 0 : false))
  ]) as [PoolConnection[], { id: string; name: string; method: string; teamId: string | null }[], { pool_id: string; connection_id: string }[], { pool_id: string; objects: number; bytes: number }[], { pool_id: string }[]];

  const seen = new Set<string>();
  const available = connections.filter(connection => {
    const key = physicalBucket(connection);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const names = new Map(connections.map(connection => [connection.id, connection.name]));
  const totalOf = new Map(totals.map(row => [row.pool_id, row]));

  const buckets = [];
  for (const pool of pools) {
    if (!(await poolStanding(settings, user.id, pool)).permission) continue;
    const memberIds = members.filter(member => member.pool_id === pool.id).map(member => member.connection_id);
    buckets.push({
      id: pool.id,
      name: pool.name,
      method: pool.method,
      memberIds,
      members: memberIds.map(id => names.get(id) ?? '—'),
      bytes: totalOf.get(pool.id)?.bytes ?? 0,
      objects: totalOf.get(pool.id)?.objects ?? 0,
      scanned: (await poolInventoryState(settings, pool.id)).ready,
      keys: keys.filter(key => key.pool_id === pool.id).length
    });
  }

  return {
    owner: !!isOwner,
    available: isOwner ? available.map(({ id, name }) => ({ id, name })) : [],
    buckets
  };
};

export const actions: Actions = {
  default: async event => {
    const user = await requireAuth(event);
    const settings = env(event), { drizzle: db, schema } = settings;
    const team = await (async () => {
      const options = await loadTeamOptions(settings, user);
      return options.find(item => item.id === resolveActiveTeamId(event, options));
    })();
    if (!team) return fail(403, { message: 'Pilih team terlebih dahulu.' });
    if (team.my_role !== 'owner') return fail(403, { message: 'Hanya owner team yang dapat membuat virtual bucket.' });

    const form = await event.request.formData();
    const name = String(form.get('name') ?? '').trim();
    const method = String(form.get('method') ?? '');
    const ids = [...new Set(form.getAll('member').map(String).filter(Boolean))];
    if (!BUCKET_NAME.test(name)) return fail(400, { message: NAME_MESSAGE });
    if (!isRoutingMethod(method) || ids.length < 1) {
      return fail(400, { message: 'Pilih satu metode dan minimal satu akun R2.' });
    }

    try {
      await validateMembers(settings, team.id, ids);
      await assertNameFree(settings, name);
    } catch (cause) {
      if (isHttpError(cause)) return fail(cause.status, { message: cause.body.message });
      throw cause;
    }

    const id = crypto.randomUUID();
    await db.batch([
      db.insert(schema.storagePools).values({ id, name, method, teamId: team.id }),
      db.insert(schema.storagePoolMembers).values(ids.map((connectionId, position) => ({ poolId: id, connectionId, position })))
    ]);
    // Pindai akun target supaya bucket langsung siap dipakai; bila gagal, pemindaian bisa diulang dari halaman bucket.
    await advanceInventory(settings, id).catch(() => undefined);
    return { message: 'Virtual bucket dibuat.' };
  }
};
