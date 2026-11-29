import { env, requireAuth } from '$lib/server/security';
import { loadTeams } from '$lib/server/teams';
import type { PageServerLoad } from './$types';

// Halaman Member menampilkan satu team: yang sedang dipilih di dropdown sidebar.
// Super admin hanya melihat team tempat dia sendiri menjadi anggota; akunnya diurus di halaman Pengguna.
export const load: PageServerLoad = async event => {
  const user = await requireAuth(event);
  const { activeTeamId } = await event.parent();
  // Tanpa team aktif tidak ada yang ditampilkan (jangan jatuh ke "semua tim").
  if (!activeTeamId) return { meId: user.id, team: null, connections: [] };
  const { teams, connections } = await loadTeams(env(event), user, activeTeamId);
  return { meId: user.id, team: teams[0] ?? null, connections };
};
