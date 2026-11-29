import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'vite';
import { and, eq } from 'drizzle-orm';
import { testDatabase } from './db';
import { ensureTestAdmin, grantBucket } from './helpers';
import { loadModule, loadRoute, loadPage, requestEvent, errorStatus, isHttpError, mockFetch, responseJson } from './helpers';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const database = testDatabase();
const { drizzle: db, schema } = database;
const pg = process.env.R2_TEST_POSTGRES === '1';
const secret = 'notifications-drizzle-session-secret-long-enough';
const connectionId = 'notifications-fixture';
const originalFetch = globalThis.fetch;

try {
  const { sessionToken } = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const { dispatchNotification } = await loadModule<typeof import('../src/lib/server/notifications.ts')>(vite, '/src/lib/server/notifications.ts');
  const inbox = await loadRoute(vite, '/src/routes/api/notifications/+server.ts');
  const recipientsRoute = await loadRoute(vite, '/src/routes/api/notifications/recipients/+server.ts');
  const webhook = await loadRoute(vite, '/src/routes/api/notifications/webhook/+server.ts');

  await db.insert(schema.connections).values({
    id: connectionId, name: 'Notification bucket', accountId: 'account', bucket: 'bucket',
    jurisdiction: '', accessKeyCipher: 'cipher', secretKeyCipher: 'cipher', createdAt: new Date().toISOString()
  });
  await db.insert(schema.users).values({
    id: 'member-1', name: 'Member One', email: 'member@example.test', passwordHash: 'hash',
    passwordSalt: 'salt', disabled: (pg ? 0 : false) as unknown as boolean, sessionVersion: 1, mustChangePassword: (pg ? 0 : false) as unknown as boolean,
    createdAt: new Date().toISOString()
  });
  await grantBucket(db, schema, pg, 'member-1', connectionId, 'read');
  await db.insert(schema.notificationRecipients).values({ userId: 'admin', capacity: (pg ? 1 : true) as unknown as boolean, failure: (pg ? 1 : true) as unknown as boolean });
  await db.insert(schema.notificationRecipients).values({ userId: 'member-1', capacity: (pg ? 1 : true) as unknown as boolean, failure: (pg ? 1 : true) as unknown as boolean });

  const adminToken = await sessionToken(secret, await ensureTestAdmin(database));
  const memberToken = await sessionToken(secret, 'member-1', 1);
  const event = (path: string, method = 'GET', token = adminToken, body?: unknown): import('./helpers').TestRequestEvent => {
    const url = new URL('https://app.example.test' + path);
    return requestEvent({
      url, params: {},
      platform: { env: {
        DB: {}, SESSION_SECRET: secret, ENCRYPTION_KEY: secret,
        drizzle: db, schema, dialect: pg ? 'postgres' : 'sqlite'
      } },
      cookies: { get: (name: string) => name === 'r2_session' ? token : undefined },
      request: new Request(url, {
        method,
        ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {})
      })
    });
  };

  await dispatchNotification({ drizzle: db, schema }, connectionId, 'capacity');
  await dispatchNotification({ drizzle: db, schema }, connectionId, 'capacity');
  await dispatchNotification({ drizzle: db, schema }, connectionId, 'failure');
  assert.equal((await db.select().from(schema.notifications)).length, 4);
  assert.equal((await db.select().from(schema.webhookOutbox)).length, 2);

  const memberEntries = await responseJson<{entries:{bucket:string}[]}>(await inbox.GET(event('/api/notifications', 'GET', memberToken)));
  assert.equal(memberEntries.entries.length, 2);
  assert.ok(memberEntries.entries.every(row => row.bucket === 'Notification bucket'));
  const adminEntries = await responseJson<{entries:unknown[]}>(await inbox.GET(event('/api/notifications')));
  assert.equal(adminEntries.entries.length, 2);

  assert.deepEqual(await (await inbox.PATCH(event('/api/notifications', 'PATCH', memberToken))).json(), { ok: true });
  const memberRows = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, 'member-1'));
  assert.ok(memberRows.every(row => row.readAt));
  const adminRows = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, 'admin'));
  assert.ok(adminRows.every(row => !row.readAt));

  // Penerima diatur sendiri oleh tiap pengguna: GET hanya mengembalikan baris miliknya, PUT hanya mengubah baris miliknya.
  const recipientList = await responseJson<{recipients:{userId:string;capacity:number;failure:number}[]}>(await recipientsRoute.GET(event('/api/notifications/recipients')));
  assert.deepEqual(recipientList.recipients, [{ userId: 'admin', capacity: 1, failure: 1 }]);
  const memberList = await responseJson<{recipients:{userId:string}[]}>(await recipientsRoute.GET(event('/api/notifications/recipients', 'GET', memberToken)));
  assert.deepEqual(memberList.recipients.map(row => row.userId), ['member-1']);
  assert.deepEqual(await (await recipientsRoute.PUT(event('/api/notifications/recipients', 'PUT', adminToken, { capacity: true, failure: false }))).json(), { ok: true });
  assert.deepEqual(await (await recipientsRoute.PUT(event('/api/notifications/recipients', 'PUT', memberToken, { capacity: false, failure: true }))).json(), { ok: true });
  const configured = await db.select().from(schema.notificationRecipients);
  assert.equal(configured.length, 2);
  const adminRecipient = configured.find(row => row.userId === 'admin');
  const memberRecipient = configured.find(row => row.userId === 'member-1');
  assert.ok(adminRecipient && memberRecipient);
  assert.equal(adminRecipient.capacity, pg ? 1 : true);
  assert.equal(adminRecipient.failure, pg ? 0 : false);
  assert.equal(memberRecipient.capacity, pg ? 0 : false);
  assert.equal(memberRecipient.failure, pg ? 1 : true);
  const auditRows = await db.select().from(schema.administrativeAudit)
    .where(eq(schema.administrativeAudit.action, 'notifications.recipients_updated'));
  assert.deepEqual(auditRows.map(row => row.actorId).sort(), ['admin', 'member-1']);

  // Pengaturan tidak valid ditolak dan tidak mengubah data; mematikan keduanya menghapus baris penerima.
  await assert.rejects(async () => await recipientsRoute.PUT(event('/api/notifications/recipients', 'PUT', adminToken, {
    recipients: [{ userId: 'missing-user', capacity: true, failure: false }]
  })), (e: unknown) => isHttpError(e) && e.status === 400);
  await assert.rejects(async () => await recipientsRoute.PUT(event('/api/notifications/recipients', 'PUT', memberToken, { capacity: 'yes', failure: false })), (e: unknown) => isHttpError(e) && e.status === 400);
  assert.equal((await db.select().from(schema.notificationRecipients)).length, 2);
  await recipientsRoute.PUT(event('/api/notifications/recipients', 'PUT', memberToken, { capacity: false, failure: false }));
  assert.equal((await db.select().from(schema.notificationRecipients)).length, 1);
  await recipientsRoute.PUT(event('/api/notifications/recipients', 'PUT', memberToken, { capacity: true, failure: true }));
  assert.equal((await db.select().from(schema.notificationRecipients)).length, 2);

  // Role admin saja tidak memberi akses bucket: db-admin tidak menerima notifikasi dan tidak melihat inbox
  await db.insert(schema.users).values({
    id: 'db-admin', name: 'DB Admin', email: 'db-admin@example.test', passwordHash: 'hash', passwordSalt: 'salt', role: 'admin',
    disabled: (pg ? 0 : false) as unknown as boolean, sessionVersion: 1, mustChangePassword: (pg ? 0 : false) as unknown as boolean,
    createdAt: new Date().toISOString()
  });
  await db.insert(schema.notificationRecipients).values({ userId: 'db-admin', capacity: (pg ? 1 : true) as unknown as boolean, failure: (pg ? 1 : true) as unknown as boolean });
  await dispatchNotification({ drizzle: db, schema }, connectionId, 'capacity');
  assert.equal((await db.select().from(schema.notifications).where(eq(schema.notifications.userId, 'db-admin'))).length, 0);
  const dbAdminToken = await sessionToken(secret, 'db-admin', 1);
  const dbAdminInbox = () => inbox.GET(event('/api/notifications', 'GET', dbAdminToken)).then(response => responseJson<{entries:unknown[]}>(response));
  assert.equal((await dbAdminInbox()).entries.length, 0);
  // Setelah diberi izin per bucket sebagai member tim pemilik bucket: menerima dan melihat notifikasi
  await grantBucket(db, schema, pg, 'db-admin', connectionId, 'read');
  await dispatchNotification({ drizzle: db, schema }, connectionId, 'capacity');
  assert.equal((await db.select().from(schema.notifications).where(eq(schema.notifications.userId, 'db-admin'))).length, 1);
  assert.equal((await dbAdminInbox()).entries.length, 1);
  // Setelah izin dicabut: tidak menerima notifikasi baru dan tidak melihat yang lama
  await db.delete(schema.teamMemberAccess).where(and(eq(schema.teamMemberAccess.userId, 'db-admin'), eq(schema.teamMemberAccess.connectionId, connectionId)));
  await dispatchNotification({ drizzle: db, schema }, connectionId, 'failure');
  assert.equal((await db.select().from(schema.notifications).where(eq(schema.notifications.userId, 'db-admin'))).length, 1);
  assert.equal((await dbAdminInbox()).entries.length, 0);

  await assert.rejects(async () => await webhook.POST(event('/api/notifications/webhook', 'POST')), (e: unknown) => isHttpError(e) && e.status === 409);
  const webhookEvent = event('/api/notifications/webhook');
  const webhookUrl = 'https://receiver.example.test/events';
  const webhookSecret = 'notifications-webhook-secret-at-least-32-chars';
  webhookEvent.platform.env.R2_WEBHOOK_URL = webhookUrl;
  webhookEvent.platform.env.R2_WEBHOOK_SECRET = webhookSecret;
  const deliveries: {id:string;bucketId:string;type:string}[] = [];
  mockFetch(async (request: Request) => {
    assert.equal(request.url, webhookUrl);
    assert.equal(request.redirect, 'error');
    const timestamp = request.headers.get('X-R2-Timestamp');
    const signatureHeader = request.headers.get('X-R2-Signature');
    const eventId = request.headers.get('X-R2-Event-Id');
    assert.ok(timestamp && signatureHeader && eventId);
    const body = await request.text();
    const signature = createHmac('sha256', webhookSecret).update(timestamp + '.' + body).digest('hex');
    assert.equal(signatureHeader, 'sha256=' + signature);
    const payload = JSON.parse(body) as {id:string;bucketId:string;type:string};
    assert.equal(payload.id, eventId);
    assert.equal(payload.bucketId, connectionId);
    deliveries.push(payload);
    return new Response(null, { status: payload.type === 'bucket.failure' ? 503 : 204 });
  });
  assert.deepEqual(await (await webhook.POST({ ...webhookEvent, request: new Request('https://app.example.test/api/notifications/webhook', { method: 'POST' }) })).json(), { sent: 1, retry: 1 });
  assert.equal(deliveries.length, 2);
  assert.deepEqual(await (await webhook.POST({ ...webhookEvent, request: new Request('https://app.example.test/api/notifications/webhook', { method: 'POST' }) })).json(), { sent: 0, retry: 0 });
  const [pending] = await db.select().from(schema.webhookOutbox).where(eq(schema.webhookOutbox.kind, 'failure'));
  assert.equal(pending.attempts, 1);
  assert.equal(pending.lease, null);
  assert.equal(pending.leaseUntil, null);
  assert.ok(pending.nextAttemptAt > new Date().toISOString());
  assert.deepEqual(await (await webhook.GET(webhookEvent)).json(), { configured: true, pending: 1 });

  console.log('Passed: Drizzle notification dispatch/deduplication, user visibility/read state, recipient validation/atomic audit, webhook lease/HMAC/retry (' + (pg ? 'PostgreSQL' : 'SQLite') + ').');
} finally {
  globalThis.fetch = originalFetch;
  database.close();
  await vite.close();
}
