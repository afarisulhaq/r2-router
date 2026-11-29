import { and, eq, sql } from 'drizzle-orm';
import { connectionAccessible } from './teams';
type NotificationKind = 'capacity' | 'failure';
type NotificationDatabase = { drizzle: any; schema: any };
export async function dispatchNotification(database: NotificationDatabase, connectionId: string, kind: NotificationKind) {
  const { drizzle: db, schema } = database;
  const { connections, notificationRecipients, users, notifications, webhookOutbox } = schema;
  const now = new Date().toISOString(), eventKey = now.slice(0, kind === 'capacity' ? 10 : 13);
  const enabled = kind === 'capacity' ? notificationRecipients.capacity : notificationRecipients.failure;
  const recipients = db.select({
    id: sql<string>`'notification:' || ${connectionId} || ':' || ${notificationRecipients.userId} || ':' || ${kind} || ':' || ${eventKey}`,
    userId: notificationRecipients.userId, connectionId: sql<string>`${connectionId}`,
    kind: sql<string>`${kind}`, eventKey: sql<string>`${eventKey}`, createdAt: sql<string>`${now}`, readAt: sql<null>`NULL`
  }).from(notificationRecipients).where(and(
    sql`${enabled} = 1`,
    // 'admin' = penerima lama (akun bawaan yang sudah dihapus). Role admin tidak lagi memberi akses bucket:
    // penerima harus owner tim pemilik bucket atau member dengan izin pada bucket itu.
    sql`(${notificationRecipients.userId} = 'admin' OR EXISTS (
      SELECT 1 FROM ${users}
      WHERE ${users.id} = ${notificationRecipients.userId} AND ${users.disabled} = 0
        AND ${connectionAccessible(schema, users.id, sql`${connectionId}`)}
    ))`,
    sql`EXISTS (SELECT 1 FROM ${connections} WHERE ${connections.id} = ${connectionId})`
  ));
  const inbox = db.insert(notifications).select(recipients).onConflictDoNothing();
  const outbox = db.insert(webhookOutbox).select(db.select({
    id: sql<string>`${crypto.randomUUID()}`, connectionId: connections.id,
    kind: sql<string>`${kind}`, eventKey: sql<string>`${eventKey}`,
    createdAt: sql<string>`${now}`, attempts: sql<number>`0`,
    nextAttemptAt: sql<string>`${now}`, lease: sql<null>`NULL`,
    leaseUntil: sql<null>`NULL`, sentAt: sql<null>`NULL`
  }).from(connections).where(eq(connections.id, connectionId))).onConflictDoNothing();
  const ageLimit = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const expired = db.select({ id: webhookOutbox.id }).from(webhookOutbox).where(sql`${webhookOutbox.createdAt} < ${ageLimit}`).limit(100);
  await db.batch([inbox, outbox, db.delete(webhookOutbox).where(sql`${webhookOutbox.id} IN (${expired})`)]);
}
