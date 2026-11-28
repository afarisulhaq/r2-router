import { error, json } from '@sveltejs/kit';
import { authorizeConnection } from '$lib/server/access';
import { audit } from '$lib/server/audit';
import { encrypt } from '$lib/server/security';
import type { RequestHandler } from './$types';
export const GET: RequestHandler = async event => {
  const { user, settings, connection } = await authorizeConnection(event);
  const { results } = user.admin
    ? await settings.DB.prepare('SELECT access_key_id, owner_id, name, permission, created_at, revoked FROM s3_keys WHERE connection_id = ? ORDER BY created_at DESC').bind(connection.id).all()
    : await settings.DB.prepare('SELECT access_key_id, owner_id, name, permission, created_at, revoked FROM s3_keys WHERE connection_id = ? AND owner_id = ? ORDER BY created_at DESC').bind(connection.id, user.id).all();
  return json({ keys: results, virtualBucket: connection.id, endpoint: event.url.origin + '/s3' });
};
export const POST: RequestHandler = async event => {
  const input = await event.request.json() as { name: string; permission: string };
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100 || !['read', 'write'].includes(input.permission)) throw error(400, 'Nama dan izin key tidak valid.');
  const { user, settings, connection } = await authorizeConnection(event, input.permission === 'write');
  const hex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
  const accessKeyId = 'R2H' + hex(12), secretAccessKey = hex(32);
  await settings.DB.batch([
    settings.DB.prepare('INSERT INTO s3_keys (access_key_id, owner_id, connection_id, name, permission, secret_cipher, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(accessKeyId, user.id, connection.id, input.name.trim(), input.permission, await encrypt(secretAccessKey, settings.ENCRYPTION_KEY), new Date().toISOString()),
    audit(settings.DB, user.id, 'key.created', accessKeyId, { connection: connection.id, permission: input.permission })
  ]);
  return json({ accessKeyId, secretAccessKey, virtualBucket: connection.id, endpoint: event.url.origin + '/s3' }, { status: 201, headers: { 'cache-control': 'no-store' } });
};
export const DELETE: RequestHandler = async event => {
  const { user, settings, connection } = await authorizeConnection(event);
  const id = event.url.searchParams.get('accessKeyId');
  if (!id) throw error(400, 'Access key ID wajib diisi.');
  const condition = 'access_key_id = ? AND connection_id = ? AND revoked = 0' + (user.admin ? '' : ' AND owner_id = ?');
  const args = user.admin ? [id, connection.id] : [id, connection.id, user.id];
  await settings.DB.batch([
    settings.DB.prepare(`INSERT INTO administrative_audit (id, actor_id, action, subject, detail, created_at)
      SELECT ?, ?, 'key.revoked', access_key_id, ?, ? FROM s3_keys WHERE ${condition}`)
      .bind(crypto.randomUUID(), user.id, JSON.stringify({ connection: connection.id }), new Date().toISOString(), ...args),
    settings.DB.prepare(`UPDATE s3_keys SET revoked = 1 WHERE ${condition}`).bind(...args)
  ]);
  return json({ ok: true });
};
