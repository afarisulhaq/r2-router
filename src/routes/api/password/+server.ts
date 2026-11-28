import { error, json } from '@sveltejs/kit';
import { env, hashPassword, requireAuth, sameSecret, sessionToken, setSession } from '$lib/server/security';
import type { RequestHandler } from './$types';
export const POST: RequestHandler = async event => {
  const user = await requireAuth(event), settings = env(event);
  if (user.admin) throw error(400, 'Password admin dikelola lewat APP_PASSWORD pada Worker secret.');
  const input = await event.request.json() as { currentPassword: string; newPassword: string };
  if (typeof input.currentPassword !== 'string' || input.currentPassword.length > 1024 || typeof input.newPassword !== 'string' || input.newPassword.length < 16 || input.newPassword.length > 1024 || input.currentPassword === input.newPassword) throw error(400, 'Gunakan kata sandi baru yang berbeda, minimal 16 karakter.');
  const member = await settings.DB.prepare('SELECT password_hash, password_salt, session_version FROM team_users WHERE id = ?').bind(user.id).first<{ password_hash: string; password_salt: string; session_version: number }>();
  if (!member || !sameSecret((await hashPassword(input.currentPassword, member.password_salt)).hash, member.password_hash)) throw error(401, 'Kata sandi saat ini salah.');
  const password = await hashPassword(input.newPassword);
  await settings.DB.prepare('UPDATE team_users SET password_hash = ?, password_salt = ?, session_version = session_version + 1, must_change_password = 0 WHERE id = ?').bind(password.hash, password.salt, user.id).run();
  setSession(event, await sessionToken(settings.SESSION_SECRET, user.id, member.session_version + 1));
  return json({ ok: true });
};
