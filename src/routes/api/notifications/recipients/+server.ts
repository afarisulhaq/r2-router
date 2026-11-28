import { error, json } from '@sveltejs/kit';
import { audit } from '$lib/server/audit';
import { env, requireAdmin } from '$lib/server/security';
import type { RequestHandler } from './$types';

type Recipient = { userId: string; capacity: boolean; failure: boolean };

export const GET: RequestHandler = async event => {
  await requireAdmin(event);
  const { results } = await env(event).DB.prepare('SELECT user_id AS userId, capacity, failure FROM notification_recipients').all();
  return json({ recipients: results });
};

export const PUT: RequestHandler = async event => {
  const admin = await requireAdmin(event);
  const db = env(event).DB;
  const { recipients } = await event.request.json() as { recipients?: Recipient[] };
  if (!Array.isArray(recipients) || recipients.length > 1000 || recipients.some(row =>
    !row || typeof row.userId !== 'string' || typeof row.capacity !== 'boolean' || typeof row.failure !== 'boolean'
  ) || new Set(recipients.map(row => row.userId)).size !== recipients.length) {
    throw error(400, 'Daftar penerima tidak valid.');
  }
  const configured = recipients.filter(row => row.capacity || row.failure);
  const changes = JSON.stringify(configured);
  const unknown = await db.prepare(`SELECT 1 AS invalid FROM json_each(?) AS entries
    WHERE json_extract(entries.value, '$.userId') != 'admin'
    AND NOT EXISTS (SELECT 1 FROM team_users WHERE id = json_extract(entries.value, '$.userId') AND disabled = 0)
    LIMIT 1`).bind(changes).first();
  if (unknown) throw error(400, 'Pilih penerima yang masih aktif.');
  await db.batch([
    db.prepare('DELETE FROM notification_recipients'),
    db.prepare(`INSERT INTO notification_recipients (user_id, capacity, failure)
      SELECT json_extract(value, '$.userId'), json_extract(value, '$.capacity'), json_extract(value, '$.failure') FROM json_each(?)`).bind(changes),
    audit(db, admin.id, 'notifications.recipients_updated', 'workspace', { recipients: configured })
  ]);
  return json({ ok: true });
};
