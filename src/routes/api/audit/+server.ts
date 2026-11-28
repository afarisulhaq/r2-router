import { error, json } from '@sveltejs/kit';
import { env, requireAdmin } from '$lib/server/security';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async event => {
  await requireAdmin(event);
  const before = event.url.searchParams.get('before');
  if (before && !/^[\dTZ:.+-]+\|[\da-f-]{36}$/i.test(before)) throw error(400, 'Cursor riwayat tidak valid.');
  const [createdAt, id] = before ? before.split('|') : [null, null];
  const { results } = await env(event).DB.prepare(`
    SELECT a.id, a.created_at AS createdAt, CASE WHEN a.actor_id = 'admin' THEN 'Admin workspace' ELSE COALESCE(actor.email, a.actor_id) END AS actor, a.action,
      COALESCE(u.email, c.name, a.subject) AS subject, a.detail
    FROM administrative_audit a
    LEFT JOIN team_users actor ON actor.id = a.actor_id
    LEFT JOIN team_users u ON a.action LIKE 'member.%' AND u.id = a.subject
    LEFT JOIN connections c ON a.action LIKE 'connection.%' AND c.id = a.subject
    WHERE (? IS NULL OR (a.created_at, a.id) < (?, ?))
    ORDER BY a.created_at DESC, a.id DESC LIMIT 26
  `).bind(createdAt, createdAt, id).all<{ id: string; createdAt: string }>();
  const entries = results.slice(0, 25);
  const last = entries.at(-1);
  return json({ entries, next: results.length > 25 && last ? `${last.createdAt}|${last.id}` : null });
};
