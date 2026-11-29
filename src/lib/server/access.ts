import { error } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { env, requireAuth } from './security';
import { getConnection } from './r2';
import { connectionAccess } from './teams';

// Akses bucket hanya berasal dari tim pemiliknya: owner = penuh, member = izin per bucket. Role akun admin tidak memberi akses.
export async function authorizeConnection(event: RequestEvent, write = false) {
  const user = await requireAuth(event), settings = env(event);
  const connection = await getConnection(settings, event.params.id || '');
  const access = await connectionAccess(settings, user.id, connection.id);
  if (!access.permission) throw error(404, 'Koneksi tidak ditemukan.');
  if (write && access.permission !== 'write') throw error(403, 'Kamu hanya memiliki izin baca pada bucket ini.');
  return { user, settings, connection, owner: access.owner, teamId: access.teamId as string };
}

// Pengaturan bucket (hapus, batas, kunci, kuota) hanya untuk owner tim pemilik bucket.
export async function authorizeConnectionOwner(event: RequestEvent) {
  const user = await requireAuth(event), settings = env(event);
  const connection = await getConnection(settings, event.params.id || '');
  const access = await connectionAccess(settings, user.id, connection.id);
  if (!access.permission) throw error(404, 'Koneksi tidak ditemukan.');
  if (!access.owner) throw error(403, 'Hanya owner tim yang dapat mengubah pengaturan bucket ini.');
  return { user, settings, connection, teamId: access.teamId as string };
}
