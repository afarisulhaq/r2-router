import { error, json } from '@sveltejs/kit';
import { and, desc, eq, sql } from 'drizzle-orm';
import { authorizeConnection } from '$lib/server/access';
import { audit } from '$lib/server/audit';
import { encrypt } from '$lib/server/security';
import type { RequestHandler } from './$types';

// Owner tim pemilik bucket melihat dan mencabut semua key bucket itu; member hanya key miliknya. Role akun admin tidak memberi akses.
export const GET: RequestHandler = async event => {
  const { user, settings, connection, owner } = await authorizeConnection(event, false);
  const { s3Keys } = settings.schema;
  const filters = [eq(s3Keys.connectionId, connection.id)];
  if (!owner) filters.push(eq(s3Keys.ownerId, user.id));
  const keys = await settings.drizzle.select({
    access_key_id: s3Keys.accessKeyId, owner_id: s3Keys.ownerId, name: s3Keys.name,
    permission: s3Keys.permission, created_at: s3Keys.createdAt, revoked: s3Keys.revoked
  }).from(s3Keys).where(and(...filters)).orderBy(desc(s3Keys.createdAt));
  return json({ keys, virtualBucket: connection.id, endpoint: event.url.origin + '/s3' });
};

export const POST: RequestHandler = async event => {
  const input = await event.request.json() as { name: string; permission: string };
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100 || !['read', 'write'].includes(input.permission)) throw error(400, 'Nama dan izin key tidak valid.');
  const { user, settings, connection } = await authorizeConnection(event, input.permission === 'write');
  const hex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
  const accessKeyId = 'R2H' + hex(12), secretAccessKey = hex(32), createdAt = new Date().toISOString();
  const { s3Keys, administrativeAudit } = settings.schema;
  await settings.drizzle.batch([
    settings.drizzle.insert(s3Keys).values({
      accessKeyId, ownerId: user.id, connectionId: connection.id, name: input.name.trim(),
      permission: input.permission, secretCipher: await encrypt(secretAccessKey, settings.ENCRYPTION_KEY), createdAt
    }),
    audit(settings.drizzle, settings.schema, user.id, 'key.created', accessKeyId, { connection: connection.id, permission: input.permission })
  ]);
  return json({ accessKeyId, secretAccessKey, virtualBucket: connection.id, endpoint: event.url.origin + '/s3' }, { status: 201, headers: { 'cache-control': 'no-store' } });
};

export const DELETE: RequestHandler = async event => {
  const { user, settings, connection, owner } = await authorizeConnection(event, false);
  const accessKeyId = event.url.searchParams.get('accessKeyId');
  if (!accessKeyId) throw error(400, 'Access key ID wajib diisi.');
  const { s3Keys, administrativeAudit } = settings.schema;
  const filters = [eq(s3Keys.accessKeyId, accessKeyId), eq(s3Keys.connectionId, connection.id), sql`${s3Keys.revoked} = 0`];
  if (!owner) filters.push(eq(s3Keys.ownerId, user.id));
  const where = and(...filters);
  const statements = [];
  if (settings.dialect === 'postgres') statements.push(settings.drizzle.select({ id: s3Keys.accessKeyId }).from(s3Keys).where(where).for('update'));
  statements.push(
    settings.drizzle.insert(administrativeAudit).select(settings.drizzle.select({
      id: sql<string>`${crypto.randomUUID()}`, actorId: sql<string>`${user.id}`, action: sql<string>`'key.revoked'`,
      subject: s3Keys.accessKeyId, detail: sql<string>`${JSON.stringify({ connection: connection.id })}`,
      createdAt: sql<string>`${new Date().toISOString()}`
    }).from(s3Keys).where(where)),
    settings.drizzle.update(s3Keys).set({ revoked: settings.dialect === 'postgres' ? 1 : true }).where(where)
  );
  await settings.drizzle.batch(statements);
  return json({ ok: true });
};
