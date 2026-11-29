import { and, desc, eq, isNull } from 'drizzle-orm';
import { json } from '@sveltejs/kit';
import { env, requireAuth } from '$lib/server/security';
import { connectionAccessible } from '$lib/server/teams';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async event => {
  const user = await requireAuth(event);
  const { drizzle: db, schema } = env(event);
  const n = schema.notifications, c = schema.connections;
  // Notifikasi hanya untuk bucket yang masih bisa dibuka pengguna (owner tim pemilik atau member dengan izin).
  const visible = connectionAccessible(schema, n.userId, n.connectionId);
  const entries = await db.select({
    id: n.id, kind: n.kind, bucket: c.name, createdAt: n.createdAt, readAt: n.readAt
  }).from(n).innerJoin(c, eq(c.id, n.connectionId))
    .where(and(eq(n.userId, user.id), visible))
    .orderBy(desc(n.createdAt), desc(n.id)).limit(50);
  return json({ entries });
};

export const PATCH: RequestHandler = async event => {
  const user = await requireAuth(event);
  const { drizzle: db, schema } = env(event);
  const n = schema.notifications;
  const visible = connectionAccessible(schema, n.userId, n.connectionId);
  await db.update(n).set({ readAt: new Date().toISOString() })
    .where(and(eq(n.userId, user.id), isNull(n.readAt), visible));
  return json({ ok: true });
};
