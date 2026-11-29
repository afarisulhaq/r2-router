import { error, json } from '@sveltejs/kit';
import { authorizePool } from '$lib/server/pool-access';
import { advanceInventory, createPoolKey, inventoryStatus, listPoolKeys, poolInventoryState, revokePoolKey } from '$lib/server/pool-keys';
import type { RequestHandler } from './$types';

// API key dibuat untuk virtual bucket, bukan untuk akun R2. Semua member team yang punya akses ke bucket boleh membuat key;
// izin tulis hanya bila izinnya tulis. Owner melihat dan mencabut semua key bucket; member hanya key miliknya.
export const GET: RequestHandler = async event => {
  const { user, settings, pool, role, permission } = await authorizePool(event);
  return json({
    bucket: pool.name, method: pool.method, permission, role,
    keys: await listPoolKeys(settings, pool.id, role === 'owner' ? undefined : user.id),
    inventory: inventoryStatus(await poolInventoryState(settings, pool.id)),
    endpoint: event.url.origin + '/s3'
  });
};

export const POST: RequestHandler = async event => {
  const { user, settings, pool, permission: allowed } = await authorizePool(event);
  const input = await event.request.json() as { name?: unknown; permission?: unknown };
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 100 || (input.permission !== 'read' && input.permission !== 'write')) throw error(400, 'Nama dan izin key tidak valid.');
  if (input.permission === 'write' && allowed !== 'write') throw error(403, 'Kamu hanya memiliki izin baca pada bucket ini.');
  const created = await createPoolKey(settings, user.id, pool.id, name, input.permission);
  const inventory = inventoryStatus(await advanceInventory(settings, pool.id));
  return json({ ...created, bucket: pool.name, endpoint: event.url.origin + '/s3', inventory }, { status: 201, headers: { 'cache-control': 'no-store' } });
};

export const DELETE: RequestHandler = async event => {
  const { user, settings, pool, role } = await authorizePool(event);
  const accessKeyId = event.url.searchParams.get('accessKeyId');
  if (!accessKeyId) throw error(400, 'Access key ID wajib diisi.');
  await revokePoolKey(settings, user.id, pool.id, accessKeyId, role === 'owner' ? undefined : user.id);
  return json({ ok: true });
};
