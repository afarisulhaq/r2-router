import { error, json } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import { audit } from '$lib/server/audit';
import { env, hashPassword, isUserRole, requireAdmin } from '$lib/server/security';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async event => {
  const admin = await requireAdmin(event);
  const settings = env(event), db = settings.drizzle;
  const { users, administrativeAudit } = settings.schema;
  const id = event.params.id;
  const [member] = await db.select({ id: users.id }).from(users).where(eq(users.id, id)).limit(1);
  if (!member) throw error(404, 'Anggota tidak ditemukan.');
  const input = await event.request.json() as { disabled?: boolean; password?: string; role?: string };
  const createdAt = new Date().toISOString();
  if (typeof input.password === 'string') {
    if (input.password.length < 8 || input.password.length > 1024) throw error(400, 'Kata sandi minimal 8 karakter.');
    const password = await hashPassword(input.password);
    await db.batch([
      db.update(users).set({ passwordHash: password.hash, passwordSalt: password.salt, mustChangePassword: settings.dialect === 'postgres' ? 0 : false, sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, id)),
      audit(db, settings.schema, admin.id, 'member.password_reset', id)
    ]);
  } else if (typeof input.disabled === 'boolean') {
    // Super admin tidak boleh mengunci dirinya sendiri; akun lain tetap bisa dinonaktifkan.
    if (input.disabled && id === admin.id) throw error(400, 'Kamu tidak dapat menonaktifkan akunmu sendiri.');
    await db.batch([
      db.update(users).set({ disabled: settings.dialect === 'postgres' ? Number(input.disabled) : input.disabled, sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, id)),
      audit(db, settings.schema, admin.id, input.disabled ? 'member.disabled' : 'member.enabled', id)
    ]);
  } else if (input.role !== undefined) {
    if (!isUserRole(input.role)) throw error(400, 'Role tidak valid.');
    if (input.role !== 'admin' && id === admin.id) throw error(400, 'Kamu tidak dapat mencabut role adminmu sendiri.');
    // Role dibaca dari DB pada setiap request, jadi perubahan langsung berlaku tanpa mencabut sesi.
    await db.batch([
      db.update(users).set({ role: input.role }).where(eq(users.id, id)),
      audit(db, settings.schema, admin.id, 'member.role_changed', id, { role: input.role })
    ]);
  } else throw error(400, 'Perubahan anggota tidak valid.');
  return json({ ok: true });
};
