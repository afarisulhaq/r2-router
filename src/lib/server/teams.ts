import { error } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { env, requireAuth, type Principal } from './security';

export type Permission = 'read' | 'write';
export type TeamRole = 'owner' | 'member';
export const TEAM_ROLES = ['owner', 'member'] as const;
export const isTeamRole = (value: unknown): value is TeamRole => typeof value === 'string' && (TEAM_ROLES as readonly string[]).includes(value);

type Settings = { drizzle: any; schema: any; dialect: string };

// ID tim pribadi diturunkan dari ID pengguna supaya migrasi data lama dan kode baru memakai nama yang sama.
export const personalTeamId = (userId: string) => `team-${userId}`;
const flag = (dialect: string, value: boolean) => (dialect === 'postgres' ? Number(value) : value);

// Dua statement untuk `db.batch`: tim pribadi + pemiliknya. Jalankan setelah statement yang membuat pengguna.
export function personalTeamStatements(settings: Settings, user: { id: string; name: string; createdAt: string }) {
  const { drizzle: db, schema, dialect } = settings;
  return [
    db.insert(schema.teams).values({ id: personalTeamId(user.id), name: `${user.name}'s team`, personal: flag(dialect, true), createdAt: user.createdAt }),
    db.insert(schema.teamMembers).values({ teamId: personalTeamId(user.id), userId: user.id, role: 'owner', createdAt: user.createdAt })
  ];
}

// Setiap bucket dimiliki tepat satu tim (connections.team_id). Hak akses diturunkan hanya dari keanggotaan tim itu:
// owner tim = baca-tulis penuh; member = izin per bucket dari team_member_access. Role akun (admin) tidak memberi akses bucket.
export type ConnectionAccess = { teamId: string | null; owner: boolean; permission: Permission | null };

export async function connectionAccess(settings: Settings, userId: string, connectionId: string): Promise<ConnectionAccess> {
  const { connections, teamMembers, teamMemberAccess } = settings.schema;
  const [row] = (await settings.drizzle
    .select({ teamId: connections.teamId, role: teamMembers.role, permission: teamMemberAccess.permission })
    .from(connections)
    .leftJoin(teamMembers, and(eq(teamMembers.teamId, connections.teamId), eq(teamMembers.userId, userId)))
    .leftJoin(teamMemberAccess, and(eq(teamMemberAccess.teamId, connections.teamId), eq(teamMemberAccess.userId, userId), eq(teamMemberAccess.connectionId, connections.id)))
    .where(eq(connections.id, connectionId))
    .limit(1)) as { teamId: string | null; role: TeamRole | null; permission: Permission | null }[];
  if (!row || !row.teamId || !row.role) return { teamId: row?.teamId ?? null, owner: false, permission: null };
  if (row.role === 'owner') return { teamId: row.teamId, owner: true, permission: 'write' };
  return { teamId: row.teamId, owner: false, permission: row.permission ?? null };
}

export async function userConnectionPermission(settings: Settings, userId: string, connectionId: string): Promise<Permission | null> {
  return (await connectionAccess(settings, userId, connectionId)).permission;
}

// Semua bucket yang bisa dibuka pengguna (opsional dibatasi ke satu tim). Tiap bucket milik satu tim, jadi izin tidak pernah digabung antar tim.
export async function userConnectionAccess(settings: Settings, userId: string, teamId?: string | null): Promise<Map<string, Permission>> {
  const { connections, teamMembers, teamMemberAccess } = settings.schema;
  const rows = (await settings.drizzle
    .select({ connectionId: connections.id, role: teamMembers.role, permission: teamMemberAccess.permission })
    .from(connections)
    .innerJoin(teamMembers, and(eq(teamMembers.teamId, connections.teamId), eq(teamMembers.userId, userId)))
    .leftJoin(teamMemberAccess, and(eq(teamMemberAccess.teamId, connections.teamId), eq(teamMemberAccess.userId, userId), eq(teamMemberAccess.connectionId, connections.id)))
    .where(teamId ? eq(connections.teamId, teamId) : undefined)) as { connectionId: string; role: TeamRole; permission: Permission | null }[];
  const result = new Map<string, Permission>();
  for (const row of rows) {
    const permission = row.role === 'owner' ? 'write' : row.permission;
    if (permission) result.set(row.connectionId, permission);
  }
  return result;
}

// Ekspresi SQL "pengguna ini punya akses ke bucket ini" (owner tim pemilik atau member dengan baris izin),
// untuk dipakai di dalam query lain (penerima notifikasi, filter inbox).
export function connectionAccessible(schema: any, userId: SQL | any, connectionId: SQL | any): SQL {
  const { connections, teamMembers, teamMemberAccess } = schema;
  return sql`EXISTS (
    SELECT 1 FROM ${connections} JOIN ${teamMembers} ON ${teamMembers.teamId} = ${connections.teamId}
    WHERE ${connections.id} = ${connectionId} AND ${teamMembers.userId} = ${userId}
      AND (${teamMembers.role} = 'owner' OR EXISTS (
        SELECT 1 FROM ${teamMemberAccess}
        WHERE ${teamMemberAccess.teamId} = ${connections.teamId} AND ${teamMemberAccess.userId} = ${teamMembers.userId}
          AND ${teamMemberAccess.connectionId} = ${connections.id}
      ))
  )`;
}

// Hanya owner tim yang mengelola tim (anggota, izin, bucket). Role akun admin tidak ikut campur:
// super admin mengurus akun, bukan isi tim.
export async function requireTeamManager(event: RequestEvent, teamId: string) {
  const user = await requireAuth(event), settings = env(event);
  const { teams, teamMembers } = settings.schema;
  const [team] = await settings.drizzle.select({ id: teams.id, name: teams.name, personal: teams.personal }).from(teams).where(eq(teams.id, teamId)).limit(1);
  const [membership] = await settings.drizzle.select({ role: teamMembers.role }).from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, user.id))).limit(1);
  // Bukan anggota: pura-pura tidak ada supaya ID tim tidak bisa ditebak.
  if (!team || !membership) throw error(404, 'Tim tidak ditemukan.');
  if (membership.role !== 'owner') throw error(403, 'Hanya owner tim yang dapat melakukan tindakan ini.');
  return { user, settings, team: { id: team.id as string, name: team.name as string, personal: Boolean(team.personal) } };
}

export type TeamMemberView = { id: string; name: string; email: string; role: TeamRole; account_role: 'admin' | 'member'; disabled: boolean; google_linked: boolean; has_password: boolean };
export type TeamAccessView = { user_id: string; connection_id: string; permission: Permission };
export type TeamView = {
  id: string; name: string; personal: boolean; created_at: string;
  my_role: TeamRole | null; can_manage: boolean;
  members: TeamMemberView[]; access: TeamAccessView[];
};
export type TeamConnectionView = { id: string; name: string; team_id: string };

// Tim yang terlihat: hanya tim tempat pengguna menjadi anggota (juga untuk super admin).
// Owner melihat semua bucket dan izin member timnya; member hanya melihat izinnya sendiri.
export async function loadTeams(settings: Settings, user: Principal, only?: string | null): Promise<{ teams: TeamView[]; connections: TeamConnectionView[] }> {
  const { drizzle: db, schema } = settings;
  const { teams, teamMembers, teamMemberAccess, users, connections } = schema;
  const mine = (await db.select({ teamId: teamMembers.teamId, role: teamMembers.role }).from(teamMembers).where(eq(teamMembers.userId, user.id))) as { teamId: string; role: TeamRole }[];
  const myRole = new Map(mine.map(row => [row.teamId, row.role]));
  const rows = (await (mine.length
    ? db.select().from(teams).where(inArray(teams.id, mine.map(row => row.teamId))).orderBy(desc(teams.personal), asc(teams.name), asc(teams.id))
    : Promise.resolve([]))) as { id: string; name: string; personal: number | boolean; createdAt: string }[];
  const shown = only ? rows.filter(row => row.id === only) : rows;
  const ids = shown.map(row => row.id);
  const [memberRows, accessRows, connectionRows] = ids.length ? await Promise.all([
    db.select({
      teamId: teamMembers.teamId, role: teamMembers.role, id: users.id, name: users.name, email: users.email,
      accountRole: users.role, disabled: users.disabled, googleSub: users.googleSub, passwordHash: users.passwordHash
    }).from(teamMembers).innerJoin(users, eq(users.id, teamMembers.userId)).where(inArray(teamMembers.teamId, ids))
      .orderBy(asc(users.name), asc(users.email)),
    db.select({ teamId: teamMemberAccess.teamId, userId: teamMemberAccess.userId, connectionId: teamMemberAccess.connectionId, permission: teamMemberAccess.permission })
      .from(teamMemberAccess).where(inArray(teamMemberAccess.teamId, ids)),
    db.select({ id: connections.id, name: connections.name, teamId: connections.teamId }).from(connections)
      .where(inArray(connections.teamId, ids)).orderBy(asc(connections.name), asc(connections.id))
  ]) as [any[], any[], any[]] : [[], [], []];

  const result: TeamView[] = shown.map(row => {
    const role = myRole.get(row.id) ?? null, manage = role === 'owner';
    return {
      id: row.id, name: row.name, personal: Boolean(row.personal), created_at: row.createdAt,
      my_role: role, can_manage: manage,
      members: memberRows.filter(member => member.teamId === row.id).map(member => ({
        id: member.id, name: member.name, email: member.email, role: member.role as TeamRole, account_role: (member.accountRole === 'admin' ? 'admin' : 'member') as 'admin' | 'member', disabled: Boolean(member.disabled),
        google_linked: !!member.googleSub, has_password: !!member.passwordHash
      })),
      access: accessRows.filter(item => item.teamId === row.id && (manage || item.userId === user.id))
        .map(item => ({ user_id: item.userId, connection_id: item.connectionId, permission: item.permission as Permission }))
    };
  });

  // Owner melihat semua bucket timnya; member hanya bucket yang izinnya diberikan kepadanya.
  const visible = connectionRows.filter(row => myRole.get(row.teamId) === 'owner'
    || accessRows.some(item => item.teamId === row.teamId && item.userId === user.id && item.connectionId === row.id));
  return { teams: result, connections: visible.map(row => ({ id: row.id, name: row.name, team_id: row.teamId })) };
}
