import { error } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { env, requireAuth, type Principal } from './security';

// Team aktif disimpan di cookie. Cookie memilih tim mana yang ditampilkan (daftar bucket, ringkasan);
// izin tiap bucket tetap dihitung dari tim pemilik bucket itu (lihat connectionAccess).
export const ACTIVE_TEAM_COOKIE = 'r2_team';

type Settings = { drizzle: any; schema: any; dialect: string };

export type TeamOption = {
  id: string;
  name: string;
  personal: boolean;
  mine: boolean;
  my_role: 'owner' | 'member' | null;
  members: number;
};

// Team yang bisa dipilih: hanya tim tempat pengguna menjadi anggota (role akun admin tidak menambah tim).
// Urutan: team pribadiku (aku owner-nya), lalu team lain tempat aku menjadi anggota.
export async function loadTeamOptions(settings: Settings, user: Principal): Promise<TeamOption[]> {
  const { drizzle: db, schema } = settings;
  const { teams, teamMembers } = schema;
  const mine = (await db.select({ teamId: teamMembers.teamId, role: teamMembers.role }).from(teamMembers)
    .where(eq(teamMembers.userId, user.id))) as { teamId: string; role: 'owner' | 'member' }[];
  const myRole = new Map(mine.map(row => [row.teamId, row.role]));
  const rows = (await (mine.length
    ? db.select().from(teams).where(inArray(teams.id, mine.map(row => row.teamId))).orderBy(desc(teams.personal), asc(teams.name), asc(teams.id))
    : Promise.resolve([]))) as { id: string; name: string; personal: number | boolean }[];
  const counts = new Map<string, number>();
  if (rows.length) {
    const memberRows = (await db.select({ teamId: teamMembers.teamId }).from(teamMembers)
      .where(inArray(teamMembers.teamId, rows.map(row => row.id)))) as { teamId: string }[];
    for (const row of memberRows) counts.set(row.teamId, (counts.get(row.teamId) ?? 0) + 1);
  }
  const options = rows.map(row => {
    const personal = Boolean(row.personal), role = myRole.get(row.id) ?? null;
    return {
      id: row.id, name: row.name, personal, mine: role !== null, my_role: role, members: counts.get(row.id) ?? 0
    } satisfies TeamOption;
  });
  const rank = (item: TeamOption) => (item.personal && item.my_role === 'owner' ? 0 : 1);
  return options.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

// Cookie yang kedaluwarsa (tim dihapus, keanggotaan dicabut) jatuh kembali ke team pertama.
export function resolveActiveTeamId(event: RequestEvent, teamOptions: TeamOption[]) {
  const stored = event.cookies.get(ACTIVE_TEAM_COOKIE);
  return (teamOptions.find(item => item.id === stored) ?? teamOptions[0])?.id ?? null;
}

export function setActiveTeamCookie(event: RequestEvent, id: string) {
  event.cookies.set(ACTIVE_TEAM_COOKIE, id, { path: '/', httpOnly: true, secure: event.url.protocol === 'https:', sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 });
}

// Tim aktif untuk permintaan ini (cookie, atau tim pertama bila cookie kedaluwarsa); null bila pengguna belum punya tim.
export async function activeTeamIdFor(event: RequestEvent, settings: Settings, user: Principal) {
  return resolveActiveTeamId(event, await loadTeamOptions(settings, user));
}

// Halaman/aksi yang hanya boleh dilakukan owner dari team aktif (mis. menghubungkan bucket).
export async function requireActiveTeamOwner(event: RequestEvent) {
  const user = await requireAuth(event), settings = env(event);
  const options = await loadTeamOptions(settings, user);
  const teamId = resolveActiveTeamId(event, options);
  if (!teamId) throw error(403, 'Pilih team terlebih dahulu.');
  if (options.find(item => item.id === teamId)?.my_role !== 'owner') throw error(403, 'Hanya owner team yang dapat membuka halaman ini.');
  return { user, settings, teamId };
}
