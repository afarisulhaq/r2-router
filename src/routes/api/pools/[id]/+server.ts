import { json } from '@sveltejs/kit';
import { authorizePool } from '$lib/server/pool-access';
import { deletePool, updatePool } from '$lib/server/pool-manage';
import type { RequestHandler } from './$types';

// Hanya owner team pemilik bucket yang boleh mengubah atau menghapus virtual bucket.
export const PATCH: RequestHandler = async event => {
  const { user, settings, pool } = await authorizePool(event, 'owner');
  const input = await event.request.json().catch(() => ({})) as Record<string, unknown>;
  const result = await updatePool(settings, user.id, { ...pool, teamId: pool.teamId as string }, input);
  return json({ ok: true, ...result });
};

export const DELETE: RequestHandler = async event => {
  const { user, settings, pool } = await authorizePool(event, 'owner');
  await deletePool(settings, user.id, pool);
  return json({ ok: true });
};
