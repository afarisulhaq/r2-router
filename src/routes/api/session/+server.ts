import { json, error } from '@sveltejs/kit';
import { env, hashPassword, principal, sameSecret, sessionToken, setSession } from '$lib/server/security';
import type { RequestHandler } from './$types';
import { and, eq, lt, sql } from 'drizzle-orm';
export const GET: RequestHandler = async event => { const user = await principal(event); return json({ authenticated: !!user, user }); };
export const POST: RequestHandler = async event => {
  const settings = env(event); const input = await event.request.json() as { email?: string; password?: string };
  const password = typeof input.password === 'string' ? input.password : '';
  const email = (typeof input.email === 'string' ? input.email : '').trim().toLowerCase();
  if (!password || password.length > 1024 || !email || email.length > 254) throw error(400, 'Data login tidak valid.');
  const windowStart = Math.floor(Date.now() / 900000);
  const ip = event.request.headers.get('CF-Connecting-IP') || 'local';
  const identity = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(settings.SESSION_SECRET + ip))), b => b.toString(16).padStart(2, '0')).join('');
  const { loginAttempts, users } = settings.schema;
  const [counter] = await settings.drizzle.insert(loginAttempts).values({ identity, windowStart, attempts: 1 })
    .onConflictDoUpdate({
      target: [loginAttempts.identity, loginAttempts.windowStart],
      set: { attempts: sql`${loginAttempts.attempts} + 1` }
    }).returning({ attempts: loginAttempts.attempts });
  if (counter && counter.attempts > 30) throw error(429, 'Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit.');
  await settings.drizzle.delete(loginAttempts).where(lt(loginAttempts.windowStart, windowStart - 96));
  const [member] = await settings.drizzle.select({
    id: users.id, passwordHash: users.passwordHash,
    passwordSalt: users.passwordSalt, sessionVersion: users.sessionVersion
  }).from(users).where(and(eq(users.email, email), eq(users.disabled, settings.dialect === 'postgres' ? 0 : false))).limit(1);
  const derived = await hashPassword(password, member?.passwordSalt || 'AAAAAAAAAAAAAAAAAAAAAA==');  // akun hanya-Google memakai hash kosong sehingga tak pernah cocok
  if (!member || !member.passwordHash || !sameSecret(derived.hash, member.passwordHash)) throw error(401, 'Email atau kata sandi salah.');
  setSession(event, await sessionToken(settings.SESSION_SECRET, member.id, member.sessionVersion));
  return json({ ok: true });
};
export const DELETE: RequestHandler = async event => { event.cookies.delete('r2_session', { path: '/' }); return json({ ok: true }); };
