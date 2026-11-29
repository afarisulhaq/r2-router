import { error, json } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import { env, hashPassword, isUserRole, requireAdmin, type UserRole } from '$lib/server/security';
import { personalTeamStatements } from '$lib/server/teams';
import { loadAccounts } from '$lib/server/users';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async event => {
  await requireAdmin(event);
  return json({ users: await loadAccounts(env(event)) });
};

export const POST: RequestHandler = async event => {
  const admin = await requireAdmin(event);
  const settings = env(event), db = settings.drizzle;
  const { users, administrativeAudit } = settings.schema;
  const input = await event.request.json() as { name: string; email: string; password?: string; role?: string };
  // Kata sandi opsional: tanpa kata sandi, akun hanya bisa masuk lewat Google.
  const password = typeof input.password === 'string' && input.password !== '' ? input.password : null;
  if (input.role !== undefined && !isUserRole(input.role)) throw error(400, 'Role tidak valid.');
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100 || typeof input.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) || input.email.length > 254 || (input.password !== undefined && typeof input.password !== 'string') || (password !== null && (password.length < 8 || password.length > 1024))) throw error(400, 'Isi nama dan email; kata sandi (jika diisi) minimal 8 karakter.');
  const role: UserRole = input.role ?? 'member';
  const email = input.email.trim().toLowerCase();
  const [existing] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
  if (existing) throw error(409, 'Email sudah digunakan.');
  const hashed = password ? await hashPassword(password) : { hash: '', salt: '' }, id = crypto.randomUUID(), createdAt = new Date().toISOString();
  try {
    await db.batch([
      db.insert(users).values({ id, name: input.name.trim(), email, passwordHash: hashed.hash, passwordSalt: hashed.salt, role, mustChangePassword: settings.dialect === 'postgres' ? 0 : false, createdAt }),
      // Setiap akun baru langsung punya tim pribadi dan menjadi owner-nya.
      ...personalTeamStatements(settings, { id, name: input.name.trim(), createdAt }),
      db.insert(administrativeAudit).values({ id: crypto.randomUUID(), actorId: admin.id, action: 'member.created', subject: id, detail: JSON.stringify({ email, role }), createdAt })
    ]);
  } catch (cause) {
    if (String(cause).toLowerCase().includes('unique') || String(cause).toLowerCase().includes('duplicate')) throw error(409, 'Email sudah digunakan.');
    throw cause;
  }
  return json({ id }, { status: 201 });
};
