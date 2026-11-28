import { json, error } from '@sveltejs/kit';
import { env, hashPassword, principal, sameSecret, sessionToken, setSession } from '$lib/server/security';
import type { RequestHandler } from './$types';
export const GET: RequestHandler = async event => { const user = await principal(event); return json({ authenticated: !!user, user }); };
export const POST: RequestHandler = async event => {
  const settings = env(event); const input = await event.request.json() as { email?: string; password?: string };
  const password = typeof input.password === 'string' ? input.password : '';
  const email = (typeof input.email === 'string' ? input.email : 'admin').trim().toLowerCase();
  if (!password || password.length > 1024 || email.length > 254) throw error(400, 'Data login tidak valid.');
  const windowStart = Math.floor(Date.now() / 900000);
  const ip = event.request.headers.get('CF-Connecting-IP') || 'local';
  const identity = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(settings.SESSION_SECRET + ip))), b => b.toString(16).padStart(2, '0')).join('');
  const counter = await settings.DB.prepare('INSERT INTO login_attempts (identity, window_start, attempts) VALUES (?, ?, 1) ON CONFLICT(identity, window_start) DO UPDATE SET attempts = login_attempts.attempts + 1 RETURNING attempts').bind(identity, windowStart).first<{ attempts: number }>();
  if (counter && counter.attempts > 30) throw error(429, 'Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit.');
  await settings.DB.prepare('DELETE FROM login_attempts WHERE window_start < ?').bind(windowStart - 96).run();
  if (email !== 'admin') {
    const member = await settings.DB.prepare('SELECT * FROM team_users WHERE email = ? AND disabled = 0').bind(email).first<{ id: string; password_hash: string; password_salt: string; session_version: number }>();
    const derived = await hashPassword(password, member?.password_salt || 'AAAAAAAAAAAAAAAAAAAAAA==');
    if (!member || !sameSecret(derived.hash, member.password_hash)) throw error(401, 'Email atau kata sandi salah.');
    setSession(event, await sessionToken(settings.SESSION_SECRET, member.id, member.session_version));
    return json({ ok: true });
  }
  if (!settings.APP_PASSWORD || settings.APP_PASSWORD.length < 16) throw error(503, 'APP_PASSWORD harus minimal 16 karakter.');
  const hash = async (v: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  const a = await hash(password), b = await hash(settings.APP_PASSWORD);
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  if (diff) throw error(401, 'Kata sandi salah.');
  setSession(event, await sessionToken(settings.SESSION_SECRET));
  return json({ ok: true });
};
export const DELETE: RequestHandler = async event => { event.cookies.delete('r2_session', { path: '/' }); return json({ ok: true }); };
