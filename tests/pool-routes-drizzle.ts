import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { eq } from 'drizzle-orm';
import { testDatabase } from './db';
import { ensureTestAdmin, ownBuckets } from './helpers';
import { loadModule, loadRoute, loadPage, requestEvent, errorStatus, isHttpError } from './helpers';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const database = testDatabase();
const { drizzle: db, schema } = database;
const pg = process.env.R2_TEST_POSTGRES === '1';
const secret = 'pool-routes-drizzle-session-secret-long-enough';

try {
  const { encrypt, sessionToken } = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const page = await loadPage<{ connections: { id: string; bucket: string; accountId: string }[] }>(vite, '/src/routes/(app)/pools/+page.server.ts');
  const connectionRoute = await loadRoute(vite, '/src/routes/api/connections/[id]/+server.ts');
  const token = await sessionToken(secret, await ensureTestAdmin(database));
  const fixtures = [
    { id: 'pool-route-a', name: 'Alpha', accountId: 'account-a', bucket: 'bucket-a', jurisdiction: '' },
    { id: 'pool-route-b', name: 'Beta', accountId: 'account-b', bucket: 'bucket-b', jurisdiction: 'eu' },
    { id: 'pool-route-c', name: 'Duplicate physical', accountId: 'account-a', bucket: 'bucket-a', jurisdiction: '' }
  ];
  for (const fixture of fixtures) {
    await db.insert(schema.connections).values({
      ...fixture,
      accessKeyCipher: await encrypt('access-' + fixture.id, secret),
      secretKeyCipher: await encrypt('secret-' + fixture.id, secret),
      createdAt: new Date().toISOString()
    });
  }
  await ownBuckets(database);

  const event = (url: string, method = 'GET', body?: BodyInit, auth = true): import('./helpers').TestRequestEvent => requestEvent({
    url: new URL(url),
    params: { id: fixtures[0].id },
    platform: { env: { DB: {}, SESSION_SECRET: secret, ENCRYPTION_KEY: secret, drizzle: db, schema, dialect: pg ? 'postgres' : 'sqlite' } },
    cookies: { get: () => auth ? token : undefined },
    request: new Request(url, { method, ...(body ? { body } : {}) })
  });

  // Halaman Pool memuat koneksi fisik milik team aktif untuk dikelola owner.
  assert.equal(page.actions, undefined);
  const loaded = await page.load(event('https://app.example.test/pools'));
  assert.deepEqual(loaded.connections.map(row => row.id).sort(), fixtures.map(row => row.id).sort());
  await assert.rejects(async () => await page.load(event('https://app.example.test/pools', 'GET', undefined, false)), (e: unknown) => isHttpError(e) && e.status === 401);

  // Pool dibuat langsung lewat DB (tidak ada lagi jalur UI); keanggotaan harus tersimpan berurutan.
  await db.insert(schema.storagePools).values({ id: 'pool-created-id', name: 'pool-created', method: 'round-robin' });
  await db.insert(schema.storagePoolMembers).values([
    { poolId: 'pool-created-id', connectionId: fixtures[0].id, position: 0 },
    { poolId: 'pool-created-id', connectionId: fixtures[1].id, position: 1 }
  ]);
  const members = await db.select().from(schema.storagePoolMembers).where(eq(schema.storagePoolMembers.poolId, 'pool-created-id'));
  assert.deepEqual(members.map(row => [row.connectionId, row.position]).sort(), [[fixtures[0].id, 0], [fixtures[1].id, 1]]);

  // Batasan skema: nama pool unik dan metode harus salah satu dari tiga nilai yang didukung.
  await assert.rejects(async () => await db.insert(schema.storagePools).values({ id: 'pool-dup-name', name: 'pool-created', method: 'priority' }));
  await assert.rejects(async () => await db.insert(schema.storagePools).values({ id: 'pool-bad-method', name: 'invalid-method', method: 'weighted' }));

  const connectionDelete = event('https://app.example.test/api/connections/' + fixtures[0].id, 'DELETE');
  connectionDelete.platform.env.DB = {
    prepare: () => ({ bind: () => ({ first: async () => ({
      id: fixtures[0].id, name: fixtures[0].name, account_id: fixtures[0].accountId, bucket: fixtures[0].bucket,
      jurisdiction: fixtures[0].jurisdiction, access_key_cipher: 'unused', secret_key_cipher: 'unused', created_at: 'now'
    }) }) })
  };
  await assert.rejects(async () => await connectionRoute.DELETE(connectionDelete), (e: unknown) => isHttpError(e) && e.status === 409);

  console.log('Passed: Drizzle pool summary page admin guard, membership persistence, schema constraints, and connection-delete membership guard (' + (pg ? 'PostgreSQL' : 'SQLite') + ').');
} finally {
  database.close();
  await vite.close();
}
