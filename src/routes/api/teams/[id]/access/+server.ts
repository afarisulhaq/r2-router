import { error, json } from '@sveltejs/kit';
import { and, eq, inArray } from 'drizzle-orm';
import { audit } from '$lib/server/audit';
import { requireTeamManager } from '$lib/server/teams';
import type { RequestHandler } from './$types';

// Izin bucket satu member di tim ini. Hanya owner tim: bucket adalah milik tim, bukan milik super admin.
// Body: { userId, access: [{ connectionId, permission }] } menggantikan seluruh izin member itu di tim ini.
// Owner tim selalu punya akses penuh ke bucket timnya, jadi tidak punya baris izin.
export const PUT: RequestHandler = async event => {
  const { user, settings, team } = await requireTeamManager(event, event.params.id);
  const db = settings.drizzle;
  const { connections, teamMembers, teamMemberAccess } = settings.schema;
  const input = await event.request.json() as { userId?: unknown; access?: { connectionId: string; permission: string }[] };
  if (typeof input.userId !== 'string' || !input.userId) throw error(400, 'Member wajib dipilih.');
  const access = input.access;
  if (!Array.isArray(access) || access.length > 200 || access.some(row => !row || typeof row.connectionId !== 'string' || !['read', 'write'].includes(row.permission)) || new Set(access.map(row => row.connectionId)).size !== access.length) throw error(400, 'Daftar izin tidak valid.');
  const [member] = await db.select({ role: teamMembers.role }).from(teamMembers)
    .where(and(eq(teamMembers.teamId, team.id), eq(teamMembers.userId, input.userId))).limit(1);
  if (!member) throw error(404, 'Anggota tidak ditemukan di tim ini.');
  if (member.role === 'owner') throw error(400, 'Owner tim sudah punya akses penuh ke semua bucket timnya.');
  const connectionIds = access.map(row => row.connectionId);
  if (connectionIds.length) {
    // Hanya bucket milik tim ini yang bisa diberikan.
    const found = await db.select({ id: connections.id }).from(connections).where(and(eq(connections.teamId, team.id), inArray(connections.id, connectionIds)));
    if (found.length !== connectionIds.length) throw error(400, 'Bucket tidak ditemukan di tim ini.');
  }
  await db.batch([
    db.delete(teamMemberAccess).where(and(eq(teamMemberAccess.teamId, team.id), eq(teamMemberAccess.userId, input.userId))),
    ...access.map(row => db.insert(teamMemberAccess).values({ teamId: team.id, userId: input.userId as string, connectionId: row.connectionId, permission: row.permission })),
    audit(db, settings.schema, user.id, 'team.member_access_updated', team.id, { userId: input.userId, access })
  ]);
  return json({ ok: true });
};
