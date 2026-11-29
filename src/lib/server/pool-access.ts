import { error } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { env, requireAuth } from './security';
import { userConnectionAccess, type Permission } from './teams';

type Settings = { drizzle: any; schema: any; dialect: string };
export type PoolRef = { id: string; name: string; method: string; teamId: string | null };
export type PoolStanding = { role: 'owner' | 'member' | null; permission: Permission | null };

// Virtual bucket (pool) milik satu tim. Owner tim: izin penuh. Member: harus punya akses ke setiap bucket R2 anggota pool,
// dan izin tulis hanya bila izinnya tulis di semuanya (izin terendah yang berlaku).
export async function poolStanding(settings: Settings, userId: string, pool: { id: string; teamId: string | null }): Promise<PoolStanding> {
  if (!pool.teamId) return { role: null, permission: null };
  const { teamMembers, storagePoolMembers } = settings.schema;
  const [membership] = (await settings.drizzle.select({ role: teamMembers.role }).from(teamMembers)
    .where(and(eq(teamMembers.teamId, pool.teamId), eq(teamMembers.userId, userId))).limit(1)) as { role: 'owner' | 'member' }[];
  if (!membership) return { role: null, permission: null };
  if (membership.role === 'owner') return { role: 'owner', permission: 'write' };
  const members = (await settings.drizzle.select({ id: storagePoolMembers.connectionId }).from(storagePoolMembers)
    .where(eq(storagePoolMembers.poolId, pool.id))) as { id: string }[];
  if (!members.length) return { role: 'member', permission: null };
  const access = await userConnectionAccess(settings, userId, pool.teamId);
  const permissions = members.map(member => access.get(member.id));
  if (permissions.some(permission => !permission)) return { role: 'member', permission: null };
  return { role: 'member', permission: permissions.every(permission => permission === 'write') ? 'write' : 'read' };
}

// need = 'owner' untuk tindakan yang hanya boleh dilakukan owner tim pemilik bucket.
export async function authorizePool(event: RequestEvent, need: 'member' | 'owner' = 'member') {
  const user = await requireAuth(event), settings = env(event);
  const { storagePools } = settings.schema;
  const [pool] = (await settings.drizzle.select({ id: storagePools.id, name: storagePools.name, method: storagePools.method, teamId: storagePools.teamId })
    .from(storagePools).where(eq(storagePools.id, event.params.id || '')).limit(1)) as PoolRef[];
  const standing = pool ? await poolStanding(settings, user.id, pool) : null;
  if (!pool || !standing?.permission) throw error(404, 'Bucket tidak ditemukan.');
  if (need === 'owner' && standing.role !== 'owner') throw error(403, 'Hanya owner team yang dapat melakukan tindakan ini.');
  return { user, settings, pool, role: standing.role as 'owner' | 'member', permission: standing.permission };
}
