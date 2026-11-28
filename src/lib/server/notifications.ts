type NotificationKind = 'capacity' | 'failure';

export async function dispatchNotification(db: D1Database, connectionId: string, kind: NotificationKind) {
  const now = new Date().toISOString();
  const eventKey = now.slice(0, kind === 'capacity' ? 10 : 13);
  const enabled = kind === 'capacity' ? 'capacity' : 'failure';
  const inbox = db.prepare(`
    INSERT OR IGNORE INTO notifications (id, user_id, connection_id, kind, event_key, created_at)
    SELECT lower(hex(randomblob(16))), r.user_id, ?, ?, ?, ?
    FROM notification_recipients r
    WHERE r.${enabled} = 1 AND (
      r.user_id = 'admin' OR EXISTS (
        SELECT 1 FROM team_users u JOIN bucket_access b ON b.user_id = u.id
        WHERE u.id = r.user_id AND u.disabled = 0 AND b.connection_id = ?
      )
    ) AND EXISTS (SELECT 1 FROM connections c WHERE c.id = ?)
  `).bind(connectionId, kind, eventKey, now, connectionId, connectionId);
  const outbox = db.prepare(`
    INSERT OR IGNORE INTO webhook_outbox (id, connection_id, kind, event_key, created_at, next_attempt_at)
    SELECT ?, id, ?, ?, ?, ? FROM connections WHERE id = ?
  `).bind(crypto.randomUUID(), kind, eventKey, now, now, connectionId);
  const ageLimit = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const expire = db.prepare('DELETE FROM webhook_outbox WHERE id IN (SELECT id FROM webhook_outbox WHERE created_at < ? LIMIT 100)')
    .bind(ageLimit);
  await db.batch([inbox, outbox, expire]);
}
