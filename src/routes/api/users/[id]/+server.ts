import { error, json } from '@sveltejs/kit';
import { audit } from '$lib/server/audit';
import { env, hashPassword, requireAdmin } from '$lib/server/security';
import type { RequestHandler } from './$types';
export const PATCH: RequestHandler = async event => {
  const admin = await requireAdmin(event); const db = env(event).DB;
  if (!await db.prepare('SELECT id FROM team_users WHERE id = ?').bind(event.params.id).first()) throw error(404, 'Anggota tidak ditemukan.');
  const input = await event.request.json() as { disabled?: boolean; password?: string };
  if (typeof input.password === 'string') {
    if (input.password.length < 16 || input.password.length > 1024) throw error(400, 'Kata sandi minimal 16 karakter.');
    const password = await hashPassword(input.password);
    await db.batch([
      db.prepare('UPDATE team_users SET password_hash = ?, password_salt = ?, must_change_password = 1, session_version = session_version + 1 WHERE id = ?')
        .bind(password.hash, password.salt, event.params.id),
      audit(db, admin.id, 'member.password_reset', event.params.id)
    ]);
  } else if (typeof input.disabled === 'boolean') {
    await db.batch([
      db.prepare('UPDATE team_users SET disabled = ?, session_version = session_version + 1 WHERE id = ?')
        .bind(input.disabled ? 1 : 0, event.params.id),
      audit(db, admin.id, input.disabled ? 'member.disabled' : 'member.enabled', event.params.id)
    ]);
  } else throw error(400, 'Perubahan anggota tidak valid.');
  return json({ ok: true });
};
export const PUT: RequestHandler = async event => {
  const admin = await requireAdmin(event); const db = env(event).DB;
  if (!await db.prepare('SELECT id FROM team_users WHERE id = ?').bind(event.params.id).first()) throw error(404, 'Anggota tidak ditemukan.');
  const input = await event.request.json() as { access: { connectionId: string; permission: string }[] };
  if (!Array.isArray(input.access) || input.access.length > 100 || input.access.some(row => typeof row.connectionId !== 'string' || !['read', 'write'].includes(row.permission)) || new Set(input.access.map(row => row.connectionId)).size !== input.access.length) throw error(400, 'Daftar izin tidak valid.');
  for (const row of input.access) if (!await db.prepare('SELECT id FROM connections WHERE id = ?').bind(row.connectionId).first()) throw error(400, 'Bucket tidak ditemukan.');
  await db.batch([db.prepare('DELETE FROM bucket_access WHERE user_id = ?').bind(event.params.id), ...input.access.map(row => db.prepare('INSERT INTO bucket_access (user_id, connection_id, permission) VALUES (?, ?, ?)').bind(event.params.id, row.connectionId, row.permission)), audit(db, admin.id, 'member.access_updated', event.params.id, { access: input.access })]);
  return json({ ok: true });
};
