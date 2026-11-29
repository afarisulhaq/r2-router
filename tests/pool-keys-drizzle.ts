import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { eq } from 'drizzle-orm';
import { testDatabase } from './db';
import { ensureTestAdmin, ownBuckets, grantBucket, loadModule, loadRoute, requestEvent, isHttpError, mockFetch, responseJson } from './helpers';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const database = testDatabase();
const { drizzle: db, schema } = database;
const pg = process.env.R2_TEST_POSTGRES === '1';
const secret = 'pool-keys-drizzle-session-secret-long-enough';
const poolId = 'pool-keys-drizzle-pool';
const originalFetch = globalThis.fetch;
mockFetch(async (request: Request) => {
  if (request.method === 'GET' && new URL(request.url).searchParams.has('list-type')) {
    return new Response('<ListBucketResult><IsTruncated>false</IsTruncated><EncodingType>url</EncodingType></ListBucketResult>');
  }
  throw new Error('Unexpected mocked R2 request');
});

type Listing = { bucket: string; permission: string; role: string; keys: { access_key_id: string; name: string; owner_id: string }[]; inventory: { ready: boolean; members: number } };
type Created = { accessKeyId: string; secretAccessKey: string; bucket: string; endpoint: string };

try {
  const { encrypt, decrypt, sessionToken } = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const route = await loadRoute(vite, '/src/routes/api/pools/[id]/keys/+server.ts');
  const ownerToken = await sessionToken(secret, await ensureTestAdmin(database));
  for (const [id, name] of [['bob', 'Bob'], ['carol', 'Carol']]) {
    await db.insert(schema.users).values({
      id, name, email: id + '@example.test', passwordHash: '', passwordSalt: '', role: 'member',
      disabled: pg ? 0 : false, sessionVersion: 1, mustChangePassword: pg ? 0 : false, createdAt: new Date().toISOString()
    });
  }
  const bobToken = await sessionToken(secret, 'bob', 1), carolToken = await sessionToken(secret, 'carol', 1);

  const accounts = [
    { id: 'kp-a', name: 'Alpha', accountId: 'kp-account-a', bucket: 'kp-bucket-a', jurisdiction: '' },
    { id: 'kp-b', name: 'Beta', accountId: 'kp-account-b', bucket: 'kp-bucket-b', jurisdiction: '' }
  ];
  for (const account of accounts) {
    await db.insert(schema.connections).values({
      ...account, accessKeyCipher: await encrypt('a-' + account.id, secret), secretKeyCipher: await encrypt('s-' + account.id, secret),
      createdAt: new Date().toISOString()
    });
  }
  const teamId = await ownBuckets(database);
  await db.insert(schema.storagePools).values({ id: poolId, name: 'keys-test-pool', method: 'priority', placementCursor: 0, teamId });
  await db.insert(schema.storagePoolMembers).values(accounts.map((account, position) => ({ poolId, connectionId: account.id, position })));
  // Satu team boleh punya banyak virtual bucket (index team_id tidak unik).
  await db.insert(schema.storagePools).values({ id: poolId + '-second', name: 'keys-test-pool-second', method: 'round-robin', placementCursor: 0, teamId });

  const event = (method: string, token: string | undefined, path = '', body?: unknown, id = poolId) => {
    const url = new URL('https://app.example.test/api/pools/' + id + '/keys' + path);
    return requestEvent({
      params: { id }, url,
      platform: { env: { DB: {}, SESSION_SECRET: secret, ENCRYPTION_KEY: secret, drizzle: db, schema, dialect: pg ? 'postgres' : 'sqlite' } },
      cookies: { get: () => token },
      request: new Request(url, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })
    });
  };
  const status = async (run: () => Promise<unknown>) => { try { await run(); return 200; } catch (cause) { return isHttpError(cause) ? cause.status : -1; } };

  // Tanpa login ditolak; orang di luar team tidak melihat bucket ini.
  assert.equal(await status(() => route.GET(event('GET', undefined))), 401);
  assert.equal(await status(() => route.GET(event('GET', carolToken))), 404);

  // Owner: key dibuat untuk bucket (bukan akun R2), nama wajib, izin divalidasi, secret terenkripsi.
  const empty = await responseJson<Listing>(await route.GET(event('GET', ownerToken)));
  assert.deepEqual([empty.bucket, empty.role, empty.permission, empty.keys.length], ['keys-test-pool', 'owner', 'write', 0]);
  assert.equal(await status(() => route.POST(event('POST', ownerToken, '', { name: '', permission: 'read' }))), 400);
  assert.equal(await status(() => route.POST(event('POST', ownerToken, '', { name: 'x', permission: 'admin' }))), 400);
  assert.equal(await status(() => route.POST(event('POST', ownerToken, '', { name: 'x', permission: 'read' }, 'missing-pool'))), 404);
  const response = await route.POST(event('POST', ownerToken, '', { name: 'backend', permission: 'write' }));
  assert.equal(response.status, 201);
  const ownerKey = await responseJson<Created & { inventory: { ready: boolean; members: number } }>(response);
  assert.match(ownerKey.accessKeyId, /^R2P[0-9a-f]{24}$/);
  assert.equal(ownerKey.bucket, 'keys-test-pool');
  assert.equal(ownerKey.endpoint, 'https://app.example.test/s3');
  assert.deepEqual([ownerKey.inventory.ready, ownerKey.inventory.members], [true, 2]);
  const [stored] = await db.select().from(schema.storagePoolKeys).where(eq(schema.storagePoolKeys.accessKeyId, ownerKey.accessKeyId));
  assert.deepEqual([stored.poolId, stored.permission, stored.name, stored.ownerId], [poolId, 'write', 'backend', 'admin']);
  assert.notEqual(stored.secretCipher, ownerKey.secretAccessKey);
  assert.equal(await decrypt(stored.secretCipher, secret), ownerKey.secretAccessKey);

  // Member: harus punya akses ke semua akun bucket; izin tulis hanya bila tulis di semuanya.
  await db.insert(schema.users).values({ id: 'dave', name: 'Dave', email: 'dave@example.test', passwordHash: '', passwordSalt: '', role: 'member', disabled: pg ? 0 : false, sessionVersion: 1, mustChangePassword: pg ? 0 : false, createdAt: new Date().toISOString() });
  const daveToken = await sessionToken(secret, 'dave', 1);
  await grantBucket(db, schema, pg, 'dave', 'kp-a', 'write');
  assert.equal(await status(() => route.GET(event('GET', daveToken))), 404); // belum punya akses ke kp-b

  await grantBucket(db, schema, pg, 'bob', 'kp-a', 'write');
  await grantBucket(db, schema, pg, 'bob', 'kp-b', 'read');
  const bobView = await responseJson<Listing>(await route.GET(event('GET', bobToken)));
  assert.deepEqual([bobView.role, bobView.permission, bobView.keys.length], ['member', 'read', 0]);
  assert.equal(await status(() => route.POST(event('POST', bobToken, '', { name: 'bob-write', permission: 'write' }))), 403);
  const bobKey = await responseJson<Created>(await route.POST(event('POST', bobToken, '', { name: 'bob-read', permission: 'read' })));

  // Member hanya melihat dan mencabut key miliknya; owner melihat semuanya.
  assert.deepEqual((await responseJson<Listing>(await route.GET(event('GET', bobToken)))).keys.map(row => row.name), ['bob-read']);
  assert.deepEqual((await responseJson<Listing>(await route.GET(event('GET', ownerToken)))).keys.map(row => row.name).sort(), ['backend', 'bob-read']);
  assert.equal(await status(() => route.DELETE(event('DELETE', bobToken, '?accessKeyId=' + ownerKey.accessKeyId))), 404);

  // Izin tulis member naik setelah izinnya tulis di semua akun bucket.
  await db.update(schema.teamMemberAccess).set({ permission: 'write' }).where(eq(schema.teamMemberAccess.userId, 'bob'));
  const writeKey = await route.POST(event('POST', bobToken, '', { name: 'bob-write', permission: 'write' }));
  assert.equal(writeKey.status, 201);

  // Mencabut: key hilang dari daftar, tidak bisa dicabut dua kali, dan owner boleh mencabut key member.
  assert.equal(await status(() => route.DELETE(event('DELETE', bobToken, '?accessKeyId=' + bobKey.accessKeyId))), 200);
  assert.equal(await status(() => route.DELETE(event('DELETE', bobToken, '?accessKeyId=' + bobKey.accessKeyId))), 404);
  assert.equal(await status(() => route.DELETE(event('DELETE', ownerToken))), 400);
  const { accessKeyId: bobWriteId } = await responseJson<Created>(writeKey);
  assert.equal(await status(() => route.DELETE(event('DELETE', ownerToken, '?accessKeyId=' + bobWriteId))), 200);
  assert.deepEqual((await responseJson<Listing>(await route.GET(event('GET', ownerToken)))).keys.map(row => row.name), ['backend']);

  console.log('Passed: virtual bucket keys by team role (owner all, member own, permission capped by account access), validation, encrypted secret and revoke (' + (pg ? 'PostgreSQL' : 'SQLite') + ').');
} finally {
  globalThis.fetch = originalFetch;
  await database.close();
  await vite.close();
}
