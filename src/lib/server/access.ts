import { error } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { env, requireAuth } from './security';
import { getConnection } from './r2';

export async function authorizeConnection(event: RequestEvent, write = false) {
  const user = await requireAuth(event), settings = env(event);
  const connection = await getConnection(settings.DB, event.params.id || '');
  if (!user.admin) {
    const access = await settings.DB.prepare('SELECT permission FROM bucket_access WHERE user_id = ? AND connection_id = ?').bind(user.id, connection.id).first<{ permission: string }>();
    if (!access) throw error(404, 'Koneksi tidak ditemukan.');
    if (write && access.permission !== 'write') throw error(403, 'Kamu hanya memiliki izin baca pada bucket ini.');
  }
  return { user, settings, connection };
}
