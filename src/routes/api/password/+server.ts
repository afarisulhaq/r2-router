import { error, json } from '@sveltejs/kit';
import { env, hashPassword, requireAuth, sameSecret, sessionToken, setSession } from '$lib/server/security';
import type { RequestHandler } from './$types';
import { and, eq, sql } from 'drizzle-orm';
export const POST: RequestHandler = async event => {
  const user = await requireAuth(event), settings = env(event);
  const input = await event.request.json() as { currentPassword?: string; newPassword: string };
  const { users } = settings.schema;
  const [member] = await settings.drizzle.select({
    passwordHash: users.passwordHash, passwordSalt: users.passwordSalt,
    sessionVersion: users.sessionVersion
  }).from(users).where(eq(users.id, user.id)).limit(1);
  if (!member) throw error(401, 'Kata sandi saat ini salah.');
  // Akun yang hanya memakai Google belum punya kata sandi: boleh membuatnya tanpa kata sandi saat ini.
  const hasPassword = !!member.passwordHash;
  const currentOk = typeof input.currentPassword === 'string' && input.currentPassword.length <= 1024;
  if (typeof input.newPassword !== 'string' || input.newPassword.length < 8 || input.newPassword.length > 1024 || (hasPassword && (!currentOk || input.currentPassword === input.newPassword))) throw error(400, 'Gunakan kata sandi baru yang berbeda, minimal 8 karakter.');
  if (hasPassword && !sameSecret((await hashPassword(input.currentPassword ?? '', member.passwordSalt)).hash, member.passwordHash)) throw error(401, 'Kata sandi saat ini salah.');
  const password = await hashPassword(input.newPassword);
  const [updated] = await settings.drizzle.update(users).set({
    passwordHash: password.hash, passwordSalt: password.salt,
    sessionVersion: sql`${users.sessionVersion} + 1`,
    mustChangePassword: settings.dialect === 'postgres' ? 0 : false
  }).where(and(eq(users.id, user.id), eq(users.sessionVersion, member.sessionVersion)))
    .returning({ sessionVersion: users.sessionVersion });
  if (!updated) throw error(401, 'Kata sandi saat ini salah.');
  setSession(event, await sessionToken(settings.SESSION_SECRET, user.id, updated.sessionVersion));
  return json({ ok: true });
};
