import { error, json } from '@sveltejs/kit';
import { audit } from '$lib/server/audit';
import { env, hashPassword, requireAdmin } from '$lib/server/security';
import type { RequestHandler } from './$types';
export const GET: RequestHandler = async event => {
  await requireAdmin(event); const db = env(event).DB;
  const { results: users } = await db.prepare('SELECT id, name, email, disabled, must_change_password, created_at FROM team_users ORDER BY created_at DESC').all();
  const { results: access } = await db.prepare('SELECT user_id, connection_id, permission FROM bucket_access').all();
  return json({ users, access });
};
export const POST: RequestHandler = async event => {
  const admin = await requireAdmin(event); const db = env(event).DB;
  const input = await event.request.json() as { name: string; email: string; password: string };
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100 || typeof input.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) || input.email.length > 254 || typeof input.password !== 'string' || input.password.length < 16 || input.password.length > 1024) throw error(400, 'Isi nama, email, dan kata sandi sementara minimal 16 karakter.');
  const email = input.email.trim().toLowerCase();
  if (await db.prepare('SELECT id FROM team_users WHERE email = ?').bind(email).first()) throw error(409, 'Email sudah digunakan.');
  const password = await hashPassword(input.password), id = crypto.randomUUID();
  await db.batch([
    db.prepare('INSERT INTO team_users (id, name, email, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, input.name.trim(), email, password.hash, password.salt, new Date().toISOString()),
    audit(db, admin.id, 'member.created', id, { email })
  ]);
  return json({ id }, { status: 201 });
};
