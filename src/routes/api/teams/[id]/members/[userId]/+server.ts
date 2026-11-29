import { error, json } from '@sveltejs/kit';
import { and, count, eq } from 'drizzle-orm';
import { audit } from '$lib/server/audit';
import { env, requireAuth } from '$lib/server/security';
import { isTeamRole, requireTeamManager } from '$lib/server/teams';
import type { RequestHandler } from './$types';

async function ownerCount(settings: ReturnType<typeof env>, teamId: string) {
  const { teamMembers } = settings.schema;
  const [row] = await settings.drizzle.select({ total: count() }).from(teamMembers).where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.role, 'owner')));
  return Number(row?.total ?? 0);
}

export const PATCH: RequestHandler = async event => {
  const { user, settings, team } = await requireTeamManager(event, event.params.id);
  const { teamMembers, teamMemberAccess } = settings.schema;
  const input = await event.request.json() as { role?: unknown };
  if (!isTeamRole(input.role)) throw error(400, 'Role tim tidak valid.');
  const [member] = await settings.drizzle.select({ role: teamMembers.role }).from(teamMembers)
    .where(and(eq(teamMembers.teamId, team.id), eq(teamMembers.userId, event.params.userId))).limit(1);
  if (!member) throw error(404, 'Anggota tidak ditemukan di tim ini.');
  if (member.role === 'owner' && input.role !== 'owner' && await ownerCount(settings, team.id) <= 1) throw error(400, 'Tim harus punya minimal satu owner.');
  await settings.drizzle.batch([
    settings.drizzle.update(teamMembers).set({ role: input.role }).where(and(eq(teamMembers.teamId, team.id), eq(teamMembers.userId, event.params.userId))),
    // Owner punya akses penuh, jadi izin per bucket-nya tidak berlaku lagi (dan tidak boleh hidup kembali bila nanti diturunkan).
    ...(input.role === 'owner' ? [settings.drizzle.delete(teamMemberAccess).where(and(eq(teamMemberAccess.teamId, team.id), eq(teamMemberAccess.userId, event.params.userId)))] : []),
    audit(settings.drizzle, settings.schema, user.id, 'team.member_role_changed', team.id, { userId: event.params.userId, role: input.role })
  ]);
  return json({ ok: true });
};

// Owner/admin mengeluarkan anggota; anggota biasa boleh keluar sendiri dari tim non-pribadi.
export const DELETE: RequestHandler = async event => {
  const actor = await requireAuth(event);
  const leavingSelf = actor.id === event.params.userId;
  const { user, settings, team } = leavingSelf ? await leaveContext(event) : await requireTeamManager(event, event.params.id);
  const { teamMembers, teamMemberAccess } = settings.schema;
  const [member] = await settings.drizzle.select({ role: teamMembers.role }).from(teamMembers)
    .where(and(eq(teamMembers.teamId, team.id), eq(teamMembers.userId, event.params.userId))).limit(1);
  if (!member) throw error(404, 'Anggota tidak ditemukan di tim ini.');
  if (team.personal && member.role === 'owner') throw error(400, 'Pemilik tim pribadi tidak dapat dikeluarkan.');
  if (member.role === 'owner' && await ownerCount(settings, team.id) <= 1) throw error(400, 'Tim harus punya minimal satu owner.');
  await settings.drizzle.batch([
    // Keluar dari tim berarti kehilangan semua izin bucket tim itu.
    settings.drizzle.delete(teamMemberAccess).where(and(eq(teamMemberAccess.teamId, team.id), eq(teamMemberAccess.userId, event.params.userId))),
    settings.drizzle.delete(teamMembers).where(and(eq(teamMembers.teamId, team.id), eq(teamMembers.userId, event.params.userId))),
    audit(settings.drizzle, settings.schema, user.id, leavingSelf ? 'team.member_left' : 'team.member_removed', team.id, { userId: event.params.userId })
  ]);
  return json({ ok: true });
};

async function leaveContext(event: Parameters<RequestHandler>[0]) {
  const user = await requireAuth(event), settings = env(event);
  const { teams, teamMembers } = settings.schema;
  const [team] = await settings.drizzle.select({ id: teams.id, name: teams.name, personal: teams.personal }).from(teams)
    .innerJoin(teamMembers, eq(teamMembers.teamId, teams.id))
    .where(and(eq(teams.id, event.params.id), eq(teamMembers.userId, user.id))).limit(1);
  if (!team) throw error(404, 'Tim tidak ditemukan.');
  return { user, settings, team: { id: team.id as string, name: team.name as string, personal: Boolean(team.personal) } };
}
