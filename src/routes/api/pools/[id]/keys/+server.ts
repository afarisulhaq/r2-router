import { error, json } from '@sveltejs/kit';
import { encrypt, env, requireAdmin } from '$lib/server/security';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async event => {
  await requireAdmin(event);
  const { results } = await env(event).DB.prepare('SELECT access_key_id, permission, created_at FROM storage_pool_keys WHERE pool_id = ? ORDER BY created_at DESC').bind(event.params.id).all();
  return json(results);
};

export const POST: RequestHandler = async event => {
  await requireAdmin(event);
  const settings = env(event);
  const pool = await settings.DB.prepare('SELECT name FROM storage_pools WHERE id = ?').bind(event.params.id).first<string>('name');
  if (!pool) throw error(404, 'Pool tidak ditemukan.');
  const { permission } = await event.request.json() as { permission: string };
  if (!['read', 'write'].includes(permission)) throw error(400, 'Izin key tidak valid.');
  const hex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
  const accessKeyId = 'R2P' + hex(12);
  const secretAccessKey = hex(32);
  await settings.DB.prepare('INSERT INTO storage_pool_keys (access_key_id, pool_id, permission, secret_cipher, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(accessKeyId, event.params.id, permission, await encrypt(secretAccessKey, settings.ENCRYPTION_KEY), new Date().toISOString()).run();
  return json({ accessKeyId, secretAccessKey, bucket: pool, endpoint: event.url.origin + '/s3' }, { status: 201 });
};

export const DELETE: RequestHandler = async event => {
  await requireAdmin(event);
  await env(event).DB.prepare('DELETE FROM storage_pool_keys WHERE pool_id = ? AND access_key_id = ?')
    .bind(event.params.id, event.url.searchParams.get('key') ?? '').run();
  return json({ ok: true });
};
