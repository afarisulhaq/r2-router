import { error, json } from '@sveltejs/kit';
import { env, requireAuth } from '$lib/server/security';
import { loadTeamOptions, setActiveTeamCookie } from '$lib/server/active-team';
import type { RequestHandler } from './$types';

// Pilih team aktif. Hanya tim yang memang terlihat oleh pengguna yang bisa dipilih.
export const PUT: RequestHandler = async event => {
  const user = await requireAuth(event);
  const input = await event.request.json().catch(() => ({})) as { id?: unknown };
  const id = typeof input.id === 'string' ? input.id : '';
  const teamOptions = await loadTeamOptions(env(event), user);
  if (!teamOptions.some(item => item.id === id)) throw error(404, 'Team tidak ditemukan.');
  setActiveTeamCookie(event, id);
  return json({ id });
};
