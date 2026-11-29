import { error, json } from '@sveltejs/kit';
import { and, eq, sql } from 'drizzle-orm';
import { audit } from '$lib/server/audit';
import { isTeamRole, personalTeamStatements, requireTeamManager, type TeamRole } from '$lib/server/teams';
import type { RequestHandler } from './$types';

// Undang pengguna ke tim. Email yang sudah punya akun langsung ditambahkan; email baru dibuatkan akun tanpa
// kata sandi (masuk lewat Google dengan email yang sama) beserta tim pribadinya.
export const POST: RequestHandler = async event => {
  const { user, settings, team } = await requireTeamManager(event, event.params.id);
  const db = settings.drizzle;
  const { users, teamMembers, administrativeAudit } = settings.schema;
  const input = await event.request.json() as { email?: unknown; name?: unknown; role?: unknown };
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw error(400, 'Email tidak valid.');
  if (input.role !== undefined && !isTeamRole(input.role)) throw error(400, 'Role tim tidak valid.');
  const role: TeamRole = (input.role as TeamRole | undefined) ?? 'member';
  const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim() : email.split('@')[0];
  if (name.length > 100) throw error(400, 'Nama maksimal 100 karakter.');
  const createdAt = new Date().toISOString();

  const [existing] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
  if (existing) {
    const [already] = await db.select({ role: teamMembers.role }).from(teamMembers)
      .where(and(eq(teamMembers.teamId, team.id), eq(teamMembers.userId, existing.id))).limit(1);
    if (already) throw error(409, 'Pengguna sudah menjadi anggota tim ini.');
    await db.batch([
      db.insert(teamMembers).values({ teamId: team.id, userId: existing.id, role, createdAt }),
      audit(db, settings.schema, user.id, 'team.member_added', team.id, { userId: existing.id, role })
    ]);
    return json({ id: existing.id, created: false }, { status: 201 });
  }

  const id = crypto.randomUUID();
  try {
    await db.batch([
      db.insert(users).values({ id, name, email, passwordHash: '', passwordSalt: '', role: 'member', mustChangePassword: settings.dialect === 'postgres' ? 0 : false, createdAt }),
      ...personalTeamStatements(settings, { id, name, createdAt }),
      db.insert(teamMembers).values({ teamId: team.id, userId: id, role, createdAt }),
      db.insert(administrativeAudit).values({ id: crypto.randomUUID(), actorId: user.id, action: 'member.created', subject: id, detail: JSON.stringify({ email, role: 'member', invitedTo: team.id }), createdAt }),
      audit(db, settings.schema, user.id, 'team.member_added', team.id, { userId: id, role })
    ]);
  } catch (cause) {
    if (String(cause).toLowerCase().includes('unique') || String(cause).toLowerCase().includes('duplicate')) throw error(409, 'Email sudah digunakan.');
    throw cause;
  }
  return json({ id, created: true }, { status: 201 });
};
