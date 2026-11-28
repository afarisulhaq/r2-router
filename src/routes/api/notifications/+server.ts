import { json } from '@sveltejs/kit';
import { env, requireAuth } from '$lib/server/security';
import type { RequestHandler } from './$types';

const visible = `(n.user_id = 'admin' OR EXISTS (
  SELECT 1 FROM bucket_access WHERE user_id = n.user_id AND connection_id = n.connection_id
))`;

export const GET: RequestHandler = async event => {
  const user = await requireAuth(event);
  const { results } = await env(event).DB.prepare(`
    SELECT n.id, n.kind, c.name AS bucket, n.created_at AS createdAt, n.read_at AS readAt
    FROM notifications n JOIN connections c ON c.id = n.connection_id
    WHERE n.user_id = ? AND ${visible}
    ORDER BY n.created_at DESC, n.id DESC LIMIT 50
  `).bind(user.id).all();
  return json({ entries: results });
};

export const PATCH: RequestHandler = async event => {
  const user = await requireAuth(event);
  await env(event).DB.prepare(`UPDATE notifications AS n SET read_at = ?
    WHERE n.user_id = ? AND n.read_at IS NULL AND ${visible}`).bind(new Date().toISOString(), user.id).run();
  return json({ ok: true });
};
