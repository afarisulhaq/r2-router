import { error, json } from '@sveltejs/kit';
import { env, requireAdmin } from '$lib/server/security';
import { audit } from '$lib/server/audit';
import { getConnection } from '$lib/server/r2';
import { activity } from '$lib/server/storage';
import type { RequestHandler } from './$types';
export const DELETE: RequestHandler = async event => {
  const admin = await requireAdmin(event);
  const db = env(event).DB;
  const connection = await getConnection(db, event.params.id);
  if (await db.prepare('SELECT pool_id FROM storage_pool_members WHERE connection_id = ?').bind(connection.id).first()) {
    throw error(409, 'Bucket masih menjadi anggota Storage Pool.');
  }
  await db.batch([
    db.prepare('DELETE FROM connections WHERE id = ?').bind(connection.id),
    audit(db, admin.id, 'connection.deleted', connection.id, { name: connection.name, bucket: connection.bucket })
  ]);
  return json({ ok: true });
};
export const PATCH: RequestHandler = async event => {
  const admin = await requireAdmin(event);
  const db = env(event).DB;
  const connection = await getConnection(db, event.params.id);
  const input = await event.request.json() as { maxFileBytes?: number; capacityWarningBytes?: number };
  const values = [input.maxFileBytes, input.capacityWarningBytes];
  if (values.some(value => typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)) throw error(400, 'Limit harus berupa jumlah byte positif atau 0 untuk tanpa batas.');
  await db.batch([
    db.prepare('UPDATE connections SET max_file_bytes = ?, capacity_warning_bytes = ? WHERE id = ?')
      .bind(input.maxFileBytes, input.capacityWarningBytes, connection.id),
    audit(db, admin.id, 'connection.limits_updated', connection.id, input)
  ]);
  await activity(db, connection.id, 'limits.updated', undefined, JSON.stringify(input));
  return json({ ok: true });
};
