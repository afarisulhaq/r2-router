import { error, json } from '@sveltejs/kit';
import { desc, sql } from 'drizzle-orm';
import { env, requireAdmin } from '$lib/server/security';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async event => {
  await requireAdmin(event);
  const before = event.url.searchParams.get('before');
  if (before && !/^[\dTZ:.+-]+\|[\da-f-]{36}$/i.test(before)) throw error(400, 'Cursor riwayat tidak valid.');
  const [createdAt, id] = before ? before.split('|') : [null, null];
  const settings = env(event), db = settings.drizzle;
  const { administrativeAudit: a } = settings.schema;
  const results = await db.select({
    id: a.id, createdAt: a.createdAt,
    actor: sql<string>`CASE WHEN ${a.actorId} = 'admin' THEN 'Admin workspace' ELSE COALESCE((SELECT email FROM users WHERE id = ${a.actorId}), ${a.actorId}) END`,
    action: a.action,
    subject: sql<string>`COALESCE((SELECT email FROM users WHERE ${a.action} LIKE 'member.%' AND id = ${a.subject}), (SELECT name FROM connections WHERE ${a.action} LIKE 'connection.%' AND id = ${a.subject}), ${a.subject})`,
    detail: a.detail
  }).from(a)
    .where(createdAt && id ? sql`(${a.createdAt}, ${a.id}) < (${createdAt}, ${id})` : undefined)
    .orderBy(desc(a.createdAt), desc(a.id)).limit(26);
  const entries = results.slice(0, 25);
  const last = entries.at(-1);
  return json({ entries, next: results.length > 25 && last ? `${last.createdAt}|${last.id}` : null });
};
