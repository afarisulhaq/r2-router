import { and, asc, count, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { error, json } from '@sveltejs/kit';
import { env, requireAdmin } from '$lib/server/security';
import type { RequestHandler } from './$types';

const encoder = new TextEncoder();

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
  const [queue] = await settings.drizzle.select({ pending: count() })
    .from(settings.schema.webhookOutbox).where(isNull(settings.schema.webhookOutbox.sentAt));
  return json({ configured: Boolean(deliveryConfig(settings)), pending: queue?.pending ?? 0 });
};

export const POST: RequestHandler = async event => {
  await requireAdmin(event);
  const settings = env(event);
  const config = deliveryConfig(settings);
  if (!config) throw error(409, 'URL HTTPS atau secret webhook belum dikonfigurasi.');
  const db = settings.drizzle, outbox = settings.schema.webhookOutbox;
  const started = Date.now(), now = new Date(started).toISOString(), lease = crypto.randomUUID();
  const candidates = db.select({ id: outbox.id }).from(outbox)
    .where(and(isNull(outbox.sentAt), lte(outbox.nextAttemptAt, now),
      or(isNull(outbox.leaseUntil), lte(outbox.leaseUntil, now))))
    .orderBy(asc(outbox.createdAt), asc(outbox.id)).limit(5);
  const results = await db.update(outbox).set({
    lease, leaseUntil: new Date(started + 60_000).toISOString()
  }).where(inArray(outbox.id, candidates)).returning({
    id: outbox.id, connection_id: outbox.connectionId, kind: outbox.kind,
    created_at: outbox.createdAt, attempts: outbox.attempts
  });
  const key = await crypto.subtle.importKey('raw', encoder.encode(config.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  let sent = 0, retry = 0;
  for (const item of results) {
    const body = JSON.stringify({ id: item.id, bucketId: item.connection_id, type: 'bucket.' + item.kind, createdAt: item.created_at });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signed = await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${body}`));
    const signature = Array.from(new Uint8Array(signed), byte => byte.toString(16).padStart(2, '0')).join('');
    let delivered = false;
    try {
      const response = await fetch(config.url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000), body,
        headers: { 'Content-Type': 'application/json', 'X-R2-Event-Id': item.id,
          'X-R2-Timestamp': timestamp, 'X-R2-Signature': 'sha256=' + signature }
      });
      delivered = response.ok;
      await response.body?.cancel().catch(() => {});
    } catch { delivered = false; }
    if (delivered) {
      await db.update(outbox).set({ sentAt: new Date().toISOString(), lease: null, leaseUntil: null })
        .where(and(eq(outbox.id, item.id), eq(outbox.lease, lease)));
      sent++;
    } else {
      const delay = Math.min(3600, 30 * 2 ** Math.min(item.attempts, 7));
      await db.update(outbox).set({
        attempts: sql`${outbox.attempts} + 1`,
        nextAttemptAt: new Date(Date.now() + delay * 1000).toISOString(),
        lease: null, leaseUntil: null
      }).where(and(eq(outbox.id, item.id), eq(outbox.lease, lease)));
      retry++;
    }
  }
  return json({ sent, retry });
};
