import { error, json } from '@sveltejs/kit';
import { env, requireAdmin } from '$lib/server/security';
import type { RequestHandler } from './$types';

const encoder = new TextEncoder();
type Pending = { id: string; connection_id: string; kind: 'capacity' | 'failure'; created_at: string; attempts: number };

function deliveryConfig(settings: NonNullable<App.Platform>['env']) {
  const secret = settings.R2_WEBHOOK_SECRET;
  if (!settings.R2_WEBHOOK_URL || !secret || secret.length < 32) return null;
  try {
    const url = new URL(settings.R2_WEBHOOK_URL);
    return url.protocol === 'https:' && !url.username && !url.password ? { url, secret } : null;
  } catch {
    return null;
  }
}

export const GET: RequestHandler = async event => {
  await requireAdmin(event);
  const settings = env(event);
  const queue = await settings.DB.prepare('SELECT COUNT(*) AS pending FROM webhook_outbox WHERE sent_at IS NULL').first('pending');
  return json({ configured: Boolean(deliveryConfig(settings)), pending: queue ?? 0 });
};

export const POST: RequestHandler = async event => {
  await requireAdmin(event);
  const settings = env(event);
  const config = deliveryConfig(settings);
  if (!config) throw error(409, 'URL HTTPS atau secret webhook belum dikonfigurasi.');
  const db = settings.DB;
  const started = Date.now();
  const now = new Date(started).toISOString();
  const lease = crypto.randomUUID();
  const { results } = await db.prepare(`
    UPDATE webhook_outbox SET lease = ?, lease_until = ? WHERE id IN (
      SELECT id FROM webhook_outbox WHERE sent_at IS NULL AND next_attempt_at <= ?
      AND (lease_until IS NULL OR lease_until <= ?) ORDER BY created_at ASC, id ASC LIMIT 5
    ) RETURNING id, connection_id, kind, created_at, attempts
  `).bind(lease, new Date(started + 60_000).toISOString(), now, now).all<Pending>();
  const key = await crypto.subtle.importKey('raw', encoder.encode(config.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  let sent = 0;
  let retry = 0;
  for (const item of results) {
    const body = JSON.stringify({ id: item.id, bucketId: item.connection_id, type: 'bucket.' + item.kind, createdAt: item.created_at });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signed = await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${body}`));
    const signature = Array.from(new Uint8Array(signed), byte => byte.toString(16).padStart(2, '0')).join('');
    let delivered = false;
    try {
      const response = await fetch(config.url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000), body,
        headers: {
          'Content-Type': 'application/json',
          'X-R2-Event-Id': item.id,
          'X-R2-Timestamp': timestamp,
          'X-R2-Signature': 'sha256=' + signature
        }
      });
      delivered = response.ok;
      await response.body?.cancel().catch(() => {});
    } catch {
      delivered = false;
    }
    if (delivered) {
      await db.prepare('UPDATE webhook_outbox SET sent_at = ?, lease = NULL, lease_until = NULL WHERE id = ? AND lease = ?')
        .bind(new Date().toISOString(), item.id, lease).run();
      sent++;
    } else {
      const delay = Math.min(3600, 30 * 2 ** Math.min(item.attempts, 7));
      await db.prepare('UPDATE webhook_outbox SET attempts = attempts + 1, next_attempt_at = ?, lease = NULL, lease_until = NULL WHERE id = ? AND lease = ?')
        .bind(new Date(Date.now() + delay * 1000).toISOString(), item.id, lease).run();
      retry++;
    }
  }
  return json({ sent, retry });
};
