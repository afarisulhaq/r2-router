import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { AwsClient } from 'aws4fetch';
import { eq } from 'drizzle-orm';
import { testDatabase } from './db';
import { loadModule, loadRoute, loadPage, requestEvent, svelteRequestEvent, errorStatus, isHttpError, grantBucket } from './helpers';
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const database = testDatabase();
const { drizzle: db, schema } = database;
const pg = process.env.R2_TEST_POSTGRES === '1';
const secret = 's3-auth-drizzle-test-secret-long-enough';
try {
  const security = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const { authenticateS3 } = await loadModule<typeof import('../src/lib/server/s3-gateway.ts')>(vite, '/src/lib/server/s3-gateway.ts');
  const { authorizeConnection } = await loadModule<typeof import('../src/lib/server/access.ts')>(vite, '/src/lib/server/access.ts');
  const gateway = await loadRoute(vite, '/src/routes/s3/[...path]/+server.ts');
  const encrypted = await security.encrypt('upstream-secret', secret);
  await db.insert(schema.connections).values({ id: 'bucket-1', name: 'Bucket', accountId: 'a'.repeat(32), bucket: 'physical-bucket', jurisdiction: '', accessKeyCipher: encrypted, secretKeyCipher: encrypted, createdAt: new Date().toISOString() });
  const insertKey = async (id: string, ownerId: string, permission: 'read' | 'write', revoked = false) => db.insert(schema.s3Keys).values({
    accessKeyId: id, ownerId, connectionId: 'bucket-1', name: id, permission, secretCipher: encrypted,
    createdAt: new Date().toISOString(), revoked: (pg ? Number(revoked) : revoked) as unknown as boolean
  });
  await insertKey('ADMINKEY', 'admin', 'write');
  await insertKey('READKEY', 'member-1', 'read');
  await insertKey('WRITEKEY', 'member-1', 'write');
  await insertKey('REVOKEDKEY', 'admin', 'write', true);
  await db.insert(schema.users).values({ id: 'member-1', name: 'Member', email: 'member@example.test', passwordHash: 'x', passwordSalt: 'x', disabled: (pg ? 0 : false) as unknown as boolean, sessionVersion: 1, mustChangePassword: (pg ? 0 : false) as unknown as boolean, createdAt: new Date().toISOString() });
  await grantBucket(db, schema, pg, 'member-1', 'bucket-1', 'read');
  await db.insert(schema.storagePools).values({ id: 'pool-1', name: 'Pool', method: 'priority', placementCursor: 0 });
  await db.insert(schema.storagePoolKeys).values({ accessKeyId: 'POOLREAD', poolId: 'pool-1', permission: 'read', secretCipher: encrypted, createdAt: new Date().toISOString() });
  const settings = { DB: database, drizzle: db, schema, dialect: (pg ? 'postgres' : 'sqlite') as 'postgres' | 'sqlite', ENCRYPTION_KEY: secret, SESSION_SECRET: secret };
  const sign = async (accessKeyId: string, method = 'GET', path = '/s3/bucket-1') => new AwsClient({
    accessKeyId, secretAccessKey: 'upstream-secret', region: 'auto', service: 's3'
  }).sign('https://s3.example.test' + path, { method, headers: { 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD' } });
  const event = (request: Request): import('./helpers').TestRequestEvent => requestEvent({ request, url: new URL(request.url), platform: { env: settings }, params: { path: new URL(request.url).pathname.slice(4) }, cookies: { get: () => undefined } });
  const admin = await authenticateS3(svelteRequestEvent(event(await sign('ADMINKEY'))));
  assert.ok(admin.record && admin.connection);
  assert.equal(admin.record.owner_id, 'admin');
  assert.equal(admin.connection.id, 'bucket-1');
  const read = await authenticateS3(svelteRequestEvent(event(await sign('READKEY'))));
  assert.ok(read.record);
  assert.equal(read.record.permission, 'read');
  const memberToken = await security.sessionToken(secret, 'member-1', 1);
  const accessEvent = { platform: { env: settings }, cookies: { get: () => memberToken }, url: new URL('https://app.example.test/api/connections/bucket-1'), params: { id: 'bucket-1' } };
  assert.equal((await authorizeConnection(svelteRequestEvent(requestEvent(accessEvent)))).connection.id, 'bucket-1');
  await assert.rejects(async () => await authorizeConnection(svelteRequestEvent(requestEvent(accessEvent)), true), (e: unknown) => isHttpError(e) && e.status === 403);
  const writeRequest = await sign('WRITEKEY', 'GET');
  await assert.rejects(async () => await authenticateS3(svelteRequestEvent(event(writeRequest))), (e: unknown) => isHttpError(e) && e.status === 403 && e.body.message === 'AccessDenied');
  const revokedRequest = await sign('REVOKEDKEY');
  await assert.rejects(async () => await authenticateS3(svelteRequestEvent(event(revokedRequest))), (e: unknown) => isHttpError(e) && e.status === 403 && e.body.message === 'InvalidAccessKeyId');
  const pool = await authenticateS3(svelteRequestEvent(event(await sign('POOLREAD'))));
  assert.ok(pool.poolKey);
  assert.equal(pool.poolKey.pool_id, 'pool-1');
  assert.equal(pool.poolKey.permission, 'read');
  const poolReadWriteRequest = await sign('POOLREAD', 'PUT', '/s3/Pool/object');
  assert.equal((await gateway.PUT(event(poolReadWriteRequest))).status, 403);
  const readOnlyPut = await gateway.PUT(event(await sign('READKEY', 'PUT', '/s3/bucket-1/object')));
  assert.equal(readOnlyPut.status, 403);
  await db.update(schema.users).set({ disabled: (pg ? 1 : true) as unknown as boolean }).where(eq(schema.users.id, 'member-1'));
  const disabledRequest = await sign('READKEY');
  await assert.rejects(async () => await authenticateS3(svelteRequestEvent(event(disabledRequest))), (e: unknown) => isHttpError(e) && e.status === 403 && e.body.message === 'AccessDenied');
  await db.update(schema.users).set({ disabled: (pg ? 0 : false) as unknown as boolean, mustChangePassword: (pg ? 1 : true) as unknown as boolean }).where(eq(schema.users.id, 'member-1'));
  const passwordRequest = await sign('READKEY');
  await assert.rejects(async () => await authenticateS3(svelteRequestEvent(event(passwordRequest))), (e: unknown) => isHttpError(e) && e.status === 403 && e.body.message === 'AccessDenied');
  // Role admin (super admin) tidak memberi akses bucket: tanpa keanggotaan tim pemilik bucket, key apa pun ditolak.
  await db.insert(schema.users).values({ id: 'db-admin', name: 'DB Admin', email: 'dbadmin@example.test', passwordHash: 'x', passwordSalt: 'x', role: 'admin', disabled: (pg ? 0 : false) as unknown as boolean, sessionVersion: 1, mustChangePassword: (pg ? 0 : false) as unknown as boolean, createdAt: new Date().toISOString() });
  await insertKey('DBADMINW', 'db-admin', 'write');
  await insertKey('DBADMINR', 'db-admin', 'read');
  for (const keyId of ['DBADMINW', 'DBADMINR']) {
    const noAccess = await sign(keyId);
    await assert.rejects(async () => await authenticateS3(svelteRequestEvent(event(noAccess))), (e: unknown) => isHttpError(e) && e.status === 403 && e.body.message === 'AccessDenied', 'super admin tanpa tim pemilik tidak boleh mengakses bucket');
  }
  // Sebagai owner tim pemilik bucket, akses penuh berlaku; izin per-key (read/write) tetap berlaku.
  await db.insert(schema.teamMembers).values({ teamId: 'team-admin', userId: 'db-admin', role: 'owner', createdAt: new Date().toISOString() });
  const dbAdminWrite = await authenticateS3(svelteRequestEvent(event(await sign('DBADMINW'))));
  assert.equal(dbAdminWrite.record?.owner_id, 'db-admin');
  assert.equal((await authenticateS3(svelteRequestEvent(event(await sign('DBADMINR'))))).record?.permission, 'read');
  assert.equal((await gateway.PUT(event(await sign('DBADMINR', 'PUT', '/s3/bucket-1/object')))).status, 403, 'key read-only tetap tidak boleh menulis');
  await db.update(schema.users).set({ disabled: (pg ? 1 : true) as unknown as boolean }).where(eq(schema.users.id, 'db-admin'));
  const disabledAdmin = await sign('DBADMINW');
  await assert.rejects(async () => await authenticateS3(svelteRequestEvent(event(disabledAdmin))), (e: unknown) => isHttpError(e) && e.status === 403 && e.body.message === 'AccessDenied');
  await db.update(schema.users).set({ disabled: (pg ? 0 : false) as unknown as boolean }).where(eq(schema.users.id, 'db-admin'));
  // Keluar dari tim pemilik bucket mencabut akses walau role akunnya masih admin.
  await db.delete(schema.teamMembers).where(eq(schema.teamMembers.userId, 'db-admin'));
  const removedAdmin = await sign('DBADMINW');
  await assert.rejects(async () => await authenticateS3(svelteRequestEvent(event(removedAdmin))), (e: unknown) => isHttpError(e) && e.status === 403 && e.body.message === 'AccessDenied', 'tanpa keanggotaan tim pemilik harus ditolak');
  console.log('Passed: S3 Drizzle auth, team-derived access (role admin grants none), read/write permission, disabled/session status, revoked keys, and pool keys (' + (pg ? 'PostgreSQL' : 'SQLite') + ').');
} finally {
  database.close();
  await vite.close();
}
