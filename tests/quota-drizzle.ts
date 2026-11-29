import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { testDatabase } from './db';
import { loadModule, requestEvent, errorStatus, isHttpError } from './helpers';
import { eq } from 'drizzle-orm';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const db = testDatabase();
const database = { drizzle: db.drizzle, schema: db.schema, dialect: (process.env.R2_TEST_POSTGRES === '1' ? 'postgres' : 'sqlite') as 'postgres' | 'sqlite' };
const schema = db.schema;
const pg = process.env.R2_TEST_POSTGRES === '1';
try {
  const { withQuotaMutation } = await loadModule<typeof import('../src/lib/server/quota.ts')>(vite, '/src/lib/server/quota.ts');
  const { dispatchNotification } = await loadModule<typeof import('../src/lib/server/notifications.ts')>(vite, '/src/lib/server/notifications.ts');
  const c = schema.connections, qs = schema.quotaState, qi = schema.quotaInventory, qd = schema.quotaDaily;
  const nr = schema.notificationRecipients, n = schema.notifications, outbox = schema.webhookOutbox;
  const id = 'drizzle-quota-regression';
  await db.drizzle.insert(c).values({
    id, name: id, accountId: 'a'.repeat(32), bucket: id, jurisdiction: '',
    accessKeyCipher: 'key', secretKeyCipher: 'secret', createdAt: new Date().toISOString(),
    quotaBytes: 10, quotaObjects: 2, quotaDailyWrites: 2
  });
  await db.drizzle.insert(qs).values({
    connectionId: id, generation: 'generation-1', dirty: (pg ? 0 : false) as unknown as boolean, bytes: 0, objects: 0
  });

  // A failed later statement must roll back earlier writes in the same Drizzle batch.
  await assert.rejects(async () => await db.drizzle.batch([
    db.drizzle.update(qs).set({ bytes: 99 }).where(eq(qs.connectionId, id)),
    db.drizzle.insert(qi).values({ connectionId: id, generation: 'generation-1', objectKey: 'invalid', bytes: -1 })
  ]));
  let [state] = await db.drizzle.select().from(qs);
  assert.equal(Number(state.bytes), 0);

  const stored = async () => ({ value: 'ok', stored: true });
  assert.equal(await withQuotaMutation(database, id, 'object-a', 6, stored), 'ok');
  [state] = await db.drizzle.select().from(qs);
  assert.equal(Number(state.bytes), 6);
  assert.equal(state.objects, 1);
  let [daily] = await db.drizzle.select().from(qd);
  assert.equal(daily.writes, 1);
  assert.equal((await db.drizzle.select().from(schema.quotaReservations)).length, 0);

  // Replacing an existing key charges only the byte delta and not another object.
  await withQuotaMutation(database, id, 'object-a', 4, stored);
  [state] = await db.drizzle.select().from(qs);
  assert.equal(Number(state.bytes), 4);
  assert.equal(state.objects, 1);
  [daily] = await db.drizzle.select().from(qd);
  assert.equal(daily.writes, 2);

  await assert.rejects(async () => await withQuotaMutation(database, id, 'object-b', 1, stored), (e: unknown) => isHttpError(e) && e.status === 429);
  await db.drizzle.update(c).set({ quotaDailyWrites: 0 }).where(eq(c.id, id));

  let reserved!: () => void;
  let release!: () => void;
  const reservationStarted = new Promise<void>(resolve => { reserved = resolve; });
  const proceed = new Promise<void>(resolve => { release = resolve; });
  const first = withQuotaMutation(database, id, 'concurrent-a', 6, async () => {
    reserved();
    await proceed;
    return stored();
  });
  await reservationStarted;
  await assert.rejects(async () => await withQuotaMutation(database, id, 'concurrent-b', 5, stored), (e: unknown) => isHttpError(e) && e.status === 429);
  release();
  await first;
  [state] = await db.drizzle.select().from(qs);
  assert.equal(Number(state.bytes), 10);
  assert.equal(state.objects, 2);

  await db.drizzle.update(c).set({ quotaBytes: 0, quotaObjects: 0 }).where(eq(c.id, id));
  await db.drizzle.insert(nr).values({ userId: 'admin', capacity: (pg ? 1 : true) as unknown as boolean, failure: (pg ? 1 : true) as unknown as boolean }).onConflictDoUpdate({ target: nr.userId, set: { capacity: (pg ? 1 : true) as unknown as boolean, failure: (pg ? 1 : true) as unknown as boolean } });
  await dispatchNotification(database, id, 'capacity');
  await dispatchNotification(database, id, 'capacity');
  assert.equal((await db.drizzle.select().from(n)).filter(row => row.kind === 'capacity').length, 1);
  assert.equal((await db.drizzle.select().from(outbox)).filter(row => row.kind === 'capacity').length, 1);

  await assert.rejects(async () => await withQuotaMutation(database, id, 'uncertain', 1, async () => {
    throw new Error('upstream interrupted');
  }), /upstream interrupted/);
  [state] = await db.drizzle.select().from(qs);
  assert.equal(Number(state.dirty), 1);
  assert.equal((await db.drizzle.select().from(n)).some(row => row.kind === 'failure'), true);
  assert.equal((await db.drizzle.select().from(outbox)).some(row => row.kind === 'failure'), true);

  console.log(`Passed: Drizzle quota reservations, replacement accounting, concurrent limits, atomic commits, and idempotent notifications (${pg ? 'Neon/PostgreSQL dialect' : 'D1/SQLite dialect'}).`);
} finally {
  db.close();
  await vite.close();
}
