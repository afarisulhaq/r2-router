import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { eq } from 'drizzle-orm';
import { testDatabase } from './db';
import { ensureTestAdmin, ownBuckets, grantBucket } from './helpers';
import { loadModule, loadRoute, loadPage, requestEvent, mockFetch, responseJson, isHttpError } from './helpers';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const db = testDatabase();
const originalFetch = globalThis.fetch;
try {
  const security = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const quota = await loadRoute(vite, '/src/routes/api/connections/[id]/quota/+server.ts');
  const keys = await loadRoute(vite, '/src/routes/api/connections/[id]/keys/+server.ts');
  const policy = await loadRoute(vite, '/src/routes/api/connections/[id]/policy/+server.ts');
  const secret = 'connection-quota-keys-regression-secret';
  const id = 'quota-keys-regression';
  const settings = { DB: db, drizzle: db.drizzle, schema: db.schema, dialect: db.dialect, ENCRYPTION_KEY: secret, SESSION_SECRET: secret };
  let token = await security.sessionToken(secret, await ensureTestAdmin(db));
  const adminToken = token;
  await db.drizzle.insert(db.schema.connections).values({
    id, name: 'Quota and keys fixture', accountId: 'a'.repeat(32), bucket: id, jurisdiction: '',
    accessKeyCipher: await security.encrypt('upstream-access', secret), secretKeyCipher: await security.encrypt('upstream-secret', secret),
    createdAt: new Date().toISOString()
  });
  await ownBuckets(db);
  function event(method: string, route: string, body?: unknown, paramsId = id): import('./helpers').TestRequestEvent {
    const url = new URL(`https://app.local/api/connections/${paramsId}/${route}`);
    return requestEvent({ url, params: { id: paramsId }, platform: { env: settings }, cookies: { get: () => token }, request: new Request(url, {
      method, body: body === undefined ? undefined : JSON.stringify(body), headers: body === undefined ? {} : { 'content-type': 'application/json' }
    }) });
  }

  await assert.rejects(async () => await quota.PATCH(event('PATCH', 'quota', { byteLimit: -1, objectLimit: 2, dailyLimit: 3 })), (e: unknown) => isHttpError(e) && e.status === 400);
  await db.drizzle.insert(db.schema.connections).values({
    id: 'quota-alias-fixture', name: 'Alias', accountId: 'A'.repeat(32), bucket: id, jurisdiction: '',
    accessKeyCipher: 'cipher', secretKeyCipher: 'cipher', createdAt: new Date().toISOString()
  });
  await assert.rejects(async () => await quota.PATCH(event('PATCH', 'quota', { byteLimit: 10, objectLimit: 2, dailyLimit: 2 })), (e: unknown) => isHttpError(e) && e.status === 409);
  await db.drizzle.delete(db.schema.connections).where(eq(db.schema.connections.id, 'quota-alias-fixture'));
  const configured = await responseJson<{ byteLimit: number; objectLimit: number }>(await quota.PATCH(event('PATCH', 'quota', { byteLimit: 100, objectLimit: 10, dailyLimit: 5 })));
  assert.equal(Number(configured.byteLimit), 100);
  assert.equal(Number(configured.objectLimit), 10);

  let fetchPages = 0;
  mockFetch(async (request: Request) => {
    assert.match(request.url, /r2\.cloudflarestorage\.com/);
    const url = new URL(request.url);
    fetchPages++;
    if (!url.searchParams.has('continuation-token')) return new Response('<ListBucketResult><EncodingType>url</EncodingType><Contents><Key>folder%2Ffirst%20object</Key><Size>3</Size></Contents><IsTruncated>true</IsTruncated><NextContinuationToken>next-page</NextContinuationToken></ListBucketResult>');
    assert.equal(url.searchParams.get('continuation-token'), 'next-page');
    return new Response('<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>second</Key><Size>2</Size></Contents></ListBucketResult>');
  });
  const firstPage = await responseJson<{ scanning: number; ready: number }>(await quota.POST(event('POST', 'quota')));
  assert.equal(Number(firstPage.scanning), 1);
  assert.equal(Number(firstPage.ready), 0);
  const finalPage = await responseJson<{ bytes: number; objects: number; ready: number }>(await quota.POST(event('POST', 'quota')));
  assert.equal(Number(finalPage.bytes), 5);
  assert.equal(Number(finalPage.objects), 2);
  assert.equal(Number(finalPage.ready), 1);
  assert.equal(fetchPages, 2);
  const inventory = await db.drizzle.select().from(db.schema.quotaInventory).where(eq(db.schema.quotaInventory.connectionId, id));
  assert.deepEqual(inventory.map(row => row.objectKey).sort(), ['folder/first object', 'second']);

  const minted = await responseJson<{ accessKeyId: string; secretAccessKey: string }>(await keys.POST(event('POST', 'keys', { name: 'SDK key', permission: 'write' })));
  assert.match(minted.accessKeyId, /^R2H[0-9a-f]{24}$/);
  assert.equal(minted.secretAccessKey.length, 64);
  const [persisted] = await db.drizzle.select().from(db.schema.s3Keys).where(eq(db.schema.s3Keys.accessKeyId, minted.accessKeyId));
  assert.equal(await security.decrypt(persisted.secretCipher, secret), minted.secretAccessKey);
  assert.equal(persisted.permission, 'write');
  const listed = await responseJson<{ keys: { access_key_id: string }[] }>(await keys.GET(event('GET', 'keys')));
  assert.equal(listed.keys.length, 1);
  assert.equal(listed.keys[0].access_key_id, minted.accessKeyId);
  assert.ok(!('secret_cipher' in listed.keys[0]));
  await assert.rejects(async () => await keys.POST(event('POST', 'keys', { name: 'bad', permission: 'admin' })), (e: unknown) => isHttpError(e) && e.status === 400);

  await db.drizzle.insert(db.schema.users).values({ id: 'key-member', name: 'Key Member', email: 'key-member@example.test', passwordHash: 'unused', passwordSalt: 'unused', disabled: (db.dialect === 'postgres' ? 0 : false) as unknown as boolean, sessionVersion: 1, mustChangePassword: (db.dialect === 'postgres' ? 0 : false) as unknown as boolean, createdAt: new Date().toISOString() });
  await grantBucket(db.drizzle, db.schema, db.dialect === 'postgres', 'key-member', id, 'read');
  token = await security.sessionToken(secret, 'key-member', 1);
  await assert.rejects(async () => await keys.POST(event('POST', 'keys', { name: 'forbidden', permission: 'write' })), (e: unknown) => isHttpError(e) && e.status === 403);
  const memberKey = await responseJson<{ accessKeyId: string }>(await keys.POST(event('POST', 'keys', { name: 'member read', permission: 'read' })));
  const memberList = await responseJson<{ keys: { access_key_id: string }[] }>(await keys.GET(event('GET', 'keys')));
  assert.equal(memberList.keys.length, 1);
  assert.equal(memberList.keys[0].access_key_id, memberKey.accessKeyId);
  const status = async (promise: Promise<unknown>) => { try { await promise; return 200; } catch (cause) { assert.ok(isHttpError(cause)); return cause.status; } };
  // Member (bahkan dengan izin write) tidak boleh mengubah kuota atau aturan bucket; itu hanya untuk owner tim pemilik bucket.
  await db.drizzle.update(db.schema.teamMemberAccess).set({ permission: 'write' }).where(eq(db.schema.teamMemberAccess.userId, 'key-member'));
  assert.equal(await status(quota.PATCH(event('PATCH', 'quota', { byteLimit: 1, objectLimit: 1, dailyLimit: 1 }))), 403);
  assert.equal(await status(quota.POST(event('POST', 'quota'))), 403);
  assert.equal(await status(quota.DELETE(event('DELETE', 'quota'))), 403);
  assert.equal(await status(policy.GET(event('GET', 'policy?kind=lifecycle'))), 403);
  assert.equal(await status(policy.PUT(event('PUT', 'policy?kind=lifecycle', { enabled: true, prefix: '', days: 1, confirmation: id, revision: 'x' }))), 403);
  assert.equal(await status(quota.GET(event('GET', 'quota'))), 200);
  const stillConfigured = await responseJson<{ byteLimit: number }>(await quota.GET(event('GET', 'quota')));
  assert.equal(Number(stillConfigured.byteLimit), 100);

  // Role akun admin tanpa keanggotaan tim pemilik bucket tidak punya akses sama sekali (404), termasuk kunci dan pengaturan.
  await db.drizzle.insert(db.schema.users).values({ id: 'outside-admin', name: 'Outside Admin', email: 'outside-admin@example.test', passwordHash: 'unused', passwordSalt: 'unused', role: 'admin', disabled: (db.dialect === 'postgres' ? 0 : false) as unknown as boolean, sessionVersion: 1, mustChangePassword: (db.dialect === 'postgres' ? 0 : false) as unknown as boolean, createdAt: new Date().toISOString() });
  token = await security.sessionToken(secret, 'outside-admin', 1);
  assert.equal(await status(keys.GET(event('GET', 'keys'))), 404);
  assert.equal(await status(quota.PATCH(event('PATCH', 'quota', { byteLimit: 1, objectLimit: 1, dailyLimit: 1 }))), 404);
  assert.equal(await status(policy.GET(event('GET', 'policy?kind=lifecycle'))), 404);

  // Owner melihat semua key bucket (miliknya dan milik member); member hanya miliknya.
  token = adminToken;
  const ownerList = await responseJson<{ keys: { access_key_id: string }[] }>(await keys.GET(event('GET', 'keys')));
  assert.deepEqual(ownerList.keys.map(row => row.access_key_id).sort(), [minted.accessKeyId, memberKey.accessKeyId].sort());
  // Member tidak bisa mencabut key milik orang lain; owner bisa mencabut key member.
  token = await security.sessionToken(secret, 'key-member', 1);
  await keys.DELETE(event('DELETE', 'keys?accessKeyId=' + minted.accessKeyId));
  assert.equal(Number((await db.drizzle.select().from(db.schema.s3Keys).where(eq(db.schema.s3Keys.accessKeyId, minted.accessKeyId)))[0].revoked), 0);
  token = adminToken;

  await keys.DELETE(event('DELETE', 'keys?accessKeyId=' + minted.accessKeyId));
  const [revoked] = await db.drizzle.select().from(db.schema.s3Keys).where(eq(db.schema.s3Keys.accessKeyId, minted.accessKeyId));
  assert.equal(Number(revoked.revoked), 1);
  const auditRows = await db.drizzle.select().from(db.schema.administrativeAudit);
  assert.ok(auditRows.some(row => row.action === 'key.created' && row.subject === minted.accessKeyId));
  assert.ok(auditRows.some(row => row.action === 'key.revoked' && row.subject === minted.accessKeyId));
  await keys.DELETE(event('DELETE', 'keys?accessKeyId=' + memberKey.accessKeyId));
  const [memberRevoked] = await db.drizzle.select().from(db.schema.s3Keys).where(eq(db.schema.s3Keys.accessKeyId, memberKey.accessKeyId));
  assert.equal(Number(memberRevoked.revoked), 1);
  await quota.DELETE(event('DELETE', 'quota'));
  const cancelled = await responseJson<{ scanning: number }>(await quota.GET(event('GET', 'quota')));
  assert.equal(Number(cancelled.scanning), 0);
  console.log(`Passed connection quota routes, paginated reconciliation, key permissions/encryption/revocation and audit (${db.dialect}).`);
} finally {
  globalThis.fetch = originalFetch;
  db.close();
  await vite.close();
}
