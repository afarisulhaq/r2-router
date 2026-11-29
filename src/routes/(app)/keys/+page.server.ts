import { requireAuth, env } from '$lib/server/security';
import { loadTeams } from '$lib/server/teams';
import { poolStanding } from '$lib/server/pool-access';
import { asc, eq } from 'drizzle-orm';
import type { PageServerLoad } from './$types';

// API Key dibuat untuk virtual bucket milik team aktif. Semua member melihat bucket yang boleh diaksesnya dan boleh membuat key;
// izin tulis key dibatasi izin member itu. Owner melihat semua key bucket, member hanya key miliknya.
export const load: PageServerLoad = async event => {
  const user = await requireAuth(event);
  const { activeTeamId } = await event.parent();
  const empty = { meId: user.id, owner: false, buckets: [] as { id: string; name: string; method: string; permission: 'read' | 'write' }[], members: {} as Record<string, string> };
  if (!activeTeamId) return empty;
  const settings = env(event), { storagePools } = settings.schema;
  const { teams } = await loadTeams(settings, user, activeTeamId);
  const team = teams[0];
  if (!team) return empty;
  const pools = (await settings.drizzle.select({ id: storagePools.id, name: storagePools.name, method: storagePools.method, teamId: storagePools.teamId })
    .from(storagePools).where(eq(storagePools.teamId, activeTeamId)).orderBy(asc(storagePools.name))) as { id: string; name: string; method: string; teamId: string }[];
  const buckets: typeof empty.buckets = [];
  for (const pool of pools) {
    const standing = await poolStanding(settings, user.id, pool);
    if (standing.permission) buckets.push({ id: pool.id, name: pool.name, method: pool.method, permission: standing.permission });
  }
  return {
    meId: user.id,
    owner: team.my_role === 'owner',
    buckets,
    members: Object.fromEntries(team.members.map(member => [member.id, member.name || member.email]))
  };
};
