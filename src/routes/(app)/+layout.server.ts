import { redirect } from '@sveltejs/kit';
import { count, eq } from 'drizzle-orm';
import { env, principal } from '$lib/server/security';
import { loadPoolSummary } from '$lib/server/pool-summary';
import { loadTeamOptions, resolveActiveTeamId } from '$lib/server/active-team';
import type { LayoutServerLoad } from './$types';

// Seluruh Workbench hanya untuk pengguna yang sudah masuk.
export const load: LayoutServerLoad = async (event) => {
  const { user } = await event.parent();
  if (!user) throw redirect(303, '/login');
  // Ringkasan dipakai header (endpoint, jumlah node), sidebar (hitungan, kuota), dan Settings.
  const principalUser = await principal(event);
  if (!principalUser) throw redirect(303, '/login');

  const settings = env(event);
  const { drizzle: db, schema, dialect } = settings;
  const teamOptions = await loadTeamOptions(settings, principalUser);
  const activeTeamId = resolveActiveTeamId(event, teamOptions);
  // Jumlah virtual bucket milik team yang sedang aktif.
  const [row] = activeTeamId
    ? ((await db.select({ total: count() }).from(schema.storagePools).where(eq(schema.storagePools.teamId, activeTeamId))) as { total: number }[])
    : [{ total: 0 }];
  return {
    user,
    admin: !!principalUser.admin,
    // Owner dari team yang sedang aktif: hanya owner yang menghubungkan bucket dan mengatur akses.
    isOwner: teamOptions.find((item) => item.id === activeTeamId)?.my_role === 'owner',
    dialect,
    teamOptions,
    activeTeamId,
    virtualBuckets: Number(row?.total ?? 0),
    pool: await loadPoolSummary(event, principalUser)
  };
};
