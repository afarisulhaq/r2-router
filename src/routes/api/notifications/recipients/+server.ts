import { eq } from 'drizzle-orm';
import { error, json } from '@sveltejs/kit';
import { env, requireAuth } from '$lib/server/security';
import type { RequestHandler } from './$types';

// Setiap pengguna mengatur sendiri notifikasinya. Penerima hanya mendapat notifikasi bucket yang bisa diakses lewat tim
// pemiliknya, jadi tidak ada daftar penerima lintas tim yang dikelola admin.
export const GET: RequestHandler = async event => {
  const user = await requireAuth(event);
  const { drizzle: db, schema } = env(event);
  const [row] = await db.select({
    userId: schema.notificationRecipients.userId,
    capacity: schema.notificationRecipients.capacity,
    failure: schema.notificationRecipients.failure
  }).from(schema.notificationRecipients).where(eq(schema.notificationRecipients.userId, user.id)).limit(1) as { userId: string; capacity: unknown; failure: unknown }[];
  return json({ recipients: row ? [{ ...row, capacity: Number(row.capacity), failure: Number(row.failure) }] : [] });
};

export const PUT: RequestHandler = async event => {
  const user = await requireAuth(event);
  const { drizzle: db, schema, dialect } = env(event);
  const input = await event.request.json() as { capacity?: unknown; failure?: unknown };
  if (typeof input.capacity !== 'boolean' || typeof input.failure !== 'boolean') throw error(400, 'Pengaturan notifikasi tidak valid.');
  const { capacity, failure } = input;
  const { notificationRecipients, administrativeAudit } = schema;
  await db.batch([
    db.delete(notificationRecipients).where(eq(notificationRecipients.userId, user.id)),
    ...(capacity || failure ? [db.insert(notificationRecipients).values({
      userId: user.id,
      capacity: dialect === 'postgres' ? Number(capacity) : capacity,
      failure: dialect === 'postgres' ? Number(failure) : failure
    })] : []),
    db.insert(administrativeAudit).values({
      id: crypto.randomUUID(), actorId: user.id, action: 'notifications.recipients_updated',
      subject: user.id, detail: JSON.stringify({ capacity, failure }), createdAt: new Date().toISOString()
    })
  ]);
  return json({ ok: true });
};
