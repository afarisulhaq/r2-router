import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { testDatabase } from './db';
import { ensureTestAdmin, ownBuckets } from './helpers';
import { loadModule, loadRoute, loadPage, requestEvent, svelteRequestEvent, errorStatus, mockFetch, responseJson } from './helpers';
import { eq } from 'drizzle-orm';
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const database = testDatabase();
const { drizzle: db, schema } = database;
const originalFetch = globalThis.fetch;
let nextPutStatus = 200, uploadSequence = 0;
const secret = 'pool-drizzle-test-secret-which-is-long-enough';
mockFetch(async (request: Request) => {
  const url = new URL(request.url);
  const method = request.method;
  if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-length': '5', etag: '"source-etag"' } });
  if (method === 'PUT' && url.searchParams.has('partNumber')) return new Response(null, { status: 200, headers: { etag: '"part-etag"' } });
  if (method === 'POST' && url.searchParams.has('uploads')) return new Response('<InitiateMultipartUploadResult><UploadId>pool-upload-' + (++uploadSequence) + '</UploadId></InitiateMultipartUploadResult>');
  if (method === 'POST' && url.searchParams.has('uploadId')) return new Response('<CompleteMultipartUploadResult><ETag>"multipart-etag"</ETag></CompleteMultipartUploadResult>');
  if (method === 'DELETE') return new Response(null, { status: 204 });
  if (method === 'PUT') { const status = nextPutStatus; nextPutStatus = 200; return new Response(null, { status, headers: { etag: '"object-etag"' } }); }
  if (method === 'GET' && url.searchParams.has('list-type')) return new Response('<ListBucketResult><IsTruncated>false</IsTruncated><EncodingType>url</EncodingType><Contents><Key>inventory.txt</Key><Size>5</Size><ETag>"source-etag"</ETag><LastModified>2026-01-01T00:00:00.000Z</LastModified></Contents></ListBucketResult>');
  if (method === 'GET') return new Response('object-data');
  throw new Error('Unexpected mocked R2 request');
});
try {
  const { servePoolS3 } = await loadModule<typeof import('../src/lib/server/pool-s3.ts')>(vite, '/src/lib/server/pool-s3.ts');
  const { encrypt } = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const pg = process.env.R2_TEST_POSTGRES === '1';
  const connectionId = 'pool-drizzle-connection', poolId = 'pool-drizzle-id';
  await db.insert(schema.connections).values({
    id: connectionId, name: 'Pool test', accountId: 'account-123', bucket: 'physical-bucket',
    jurisdiction: '', accessKeyCipher: await encrypt('access-key', secret),
    secretKeyCipher: await encrypt('secret-key', secret), createdAt: new Date().toISOString(),
    maxFileBytes: 1024, quotaBytes: 0, quotaObjects: 0, quotaDailyWrites: 0
  });
  const teamId = await ownBuckets(database);
  await db.insert(schema.storagePools).values({ id: poolId, name: 'virtual-pool', method: 'round-robin', placementCursor: 0, teamId });
  await db.insert(schema.storagePoolMembers).values({ poolId, connectionId, position: 0 });
  await db.insert(schema.quotaState).values({ connectionId, generation: 'generation-1', dirty: (pg ? 0 : false) as unknown as boolean, bytes: 0, objects: 0 });
  await db.insert(schema.storagePoolScans).values({ poolId, connectionId, scanId: 'scan-1', cursor: '', done: (pg ? 1 : true) as unknown as boolean });
  const invoke = async (method: string, path: string, query = '', body?: string, headers: Record<string, string> = {}) => {
    const url = new URL('https://example.test/s3/' + path + query);
    const requestHeaders = new Headers(headers);
    if (body !== undefined) requestHeaders.set('content-length', String(new TextEncoder().encode(body).byteLength));
    const request = new Request(url, { method, headers: requestHeaders, ...(body !== undefined ? { body } : {}) });
    return servePoolS3(svelteRequestEvent(requestEvent({ url, request, params: {}, cookies: { get: () => undefined }, platform: { env: { DB: {}, SESSION_SECRET: secret, ENCRYPTION_KEY: secret, drizzle: db, schema, dialect: pg ? 'postgres' : 'sqlite' } } })), database, secret, { pool_id: poolId, permission: 'write' }, 'UNSIGNED-PAYLOAD');
  };

  const uploaded = await invoke('PUT', 'virtual-pool/report.txt', '', 'hello');
  assert.equal(uploaded.status, 200);
  let [location] = await db.select().from(schema.storagePoolObjects).where(eq(schema.storagePoolObjects.objectKey, 'report.txt'));
  assert.equal(location.state, 'ready');
  assert.equal(location.connectionId, connectionId);
  let [quota] = await db.select().from(schema.quotaState);
  assert.equal(Number(quota.bytes), 5);
  assert.equal(quota.objects, 1);
  await db.update(schema.connections).set({ quotaBytes: 11, quotaObjects: 1 }).where(eq(schema.connections.id, connectionId));
  await assert.rejects(
    () => invoke('PUT', 'virtual-pool/report.txt', '', 'replace'),
    cause => errorStatus(cause) === 409
  );
  assert.equal((await db.select().from(schema.storagePoolObjects).where(eq(schema.storagePoolObjects.objectKey, 'report.txt')))[0].sizeBytes, 5);
  const overwritten = await invoke('PUT', 'virtual-pool/report.txt', '?overwrite=1', 'hello world');
  assert.equal(overwritten.status, 200);
  [location] = await db.select().from(schema.storagePoolObjects).where(eq(schema.storagePoolObjects.objectKey, 'report.txt'));
  assert.equal(location.state, 'ready');
  assert.equal(location.sizeBytes, 11);
  [quota] = await db.select().from(schema.quotaState);
  assert.equal(Number(quota.bytes), 11);
  assert.equal(quota.objects, 1);
  await db.update(schema.connections).set({ quotaBytes: 0, quotaObjects: 0 }).where(eq(schema.connections.id, connectionId));
  const listing = await invoke('GET', 'virtual-pool', '?list-type=2&prefix=report');
  assert.ok((await listing.text()).includes('report.txt'));
  const fetched = await invoke('GET', 'virtual-pool/report.txt');
  assert.equal(await fetched.text(), 'object-data');
  const deleted = await invoke('DELETE', 'virtual-pool/report.txt');
  assert.equal(deleted.status, 204);
  assert.equal((await db.select().from(schema.storagePoolObjects)).length, 0);
  [quota] = await db.select().from(schema.quotaState);
  assert.equal(Number(quota.bytes), 0);
  assert.equal(quota.objects, 0);
  const initiated = await invoke('POST', 'virtual-pool/multipart.bin', '?uploads=');
  assert.equal(initiated.status, 200);
  let [multipartLocation] = await db.select().from(schema.storagePoolObjects).where(eq(schema.storagePoolObjects.objectKey, 'multipart.bin'));
  assert.equal(multipartLocation.state, 'pending');
  assert.equal(multipartLocation.uploadId, 'pool-upload-1');
  const part = await invoke('PUT', 'virtual-pool/multipart.bin', '?uploadId=pool-upload-1&partNumber=1', 'hello');
  assert.equal(part.status, 200);
  const completeBody = '<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>"part-etag"</ETag></Part></CompleteMultipartUpload>';
  const completed = await invoke('POST', 'virtual-pool/multipart.bin', '?uploadId=pool-upload-1', completeBody, { 'content-type': 'application/xml' });
  assert.equal(completed.status, 200);
  [multipartLocation] = await db.select().from(schema.storagePoolObjects).where(eq(schema.storagePoolObjects.objectKey, 'multipart.bin'));
  assert.equal(multipartLocation.state, 'ready');
  assert.equal(multipartLocation.sizeBytes, 5);
  assert.equal((await db.select().from(schema.uploadSessions)).find(row => row.id === 'pool-upload-1')?.status, 'completed');
  assert.equal((await db.select().from(schema.activity)).some(row => row.action === 'object.uploaded'), true);

  const abortStart = await invoke('POST', 'virtual-pool/abort.bin', '?uploads=');
  assert.equal(abortStart.status, 200);
  const aborted = await invoke('DELETE', 'virtual-pool/abort.bin', '?uploadId=pool-upload-2');
  assert.equal(aborted.status, 204);
  assert.equal((await db.select().from(schema.storagePoolObjects).where(eq(schema.storagePoolObjects.objectKey, 'abort.bin'))).length, 0);
  assert.equal((await db.select().from(schema.uploadSessions)).find(row => row.objectKey === 'abort.bin')?.status, 'aborted');

  const secondConnectionId = 'pool-drizzle-connection-2';
  await db.insert(schema.connections).values({
    id: secondConnectionId, name: 'Pool test 2', accountId: 'account-456', bucket: 'physical-bucket-2',
    jurisdiction: '', accessKeyCipher: await encrypt('access-key-2', secret),
    secretKeyCipher: await encrypt('secret-key-2', secret), createdAt: new Date().toISOString(),
    maxFileBytes: 1024, quotaBytes: 0, quotaObjects: 0, quotaDailyWrites: 0
  });
  await db.insert(schema.storagePoolMembers).values({ poolId, connectionId: secondConnectionId, position: 1 });
  await db.insert(schema.quotaState).values({ connectionId: secondConnectionId, generation: 'generation-2', dirty: (pg ? 0 : false) as unknown as boolean, bytes: 0, objects: 0 });
  const { sessionToken } = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const session = await sessionToken(secret, await ensureTestAdmin(database));
  const inventoryRoute = await loadRoute(vite, '/src/routes/api/pools/[id]/inventory/+server.ts');
  const inventoryEvent = (method: string, body?: unknown) => {
    const url = new URL('https://example.test/api/pools/' + poolId + '/inventory');
    return requestEvent({ url, params: { id: poolId }, request: new Request(url, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
      cookies: { get: () => session }, platform: { env: { DB: {}, SESSION_SECRET: secret, ENCRYPTION_KEY: secret, drizzle: db, schema, dialect: pg ? 'postgres' : 'sqlite' } } });
  };
  const scanStarted = await inventoryRoute.POST(inventoryEvent('POST', { action: 'start' }));
  assert.equal((await responseJson<{done:boolean}>(scanStarted)).done, false);
  const scanFinished = await inventoryRoute.POST(inventoryEvent('POST', { action: 'continue' }));
  assert.equal((await responseJson<{done:boolean}>(scanFinished)).done, true);
  const conflictsResponse = await inventoryRoute.GET(inventoryEvent('GET'));
  const conflicts = await responseJson<{unfinished:number;conflicts:unknown[]}>(conflictsResponse);
  assert.equal(conflicts.unfinished, 0);
  assert.equal(conflicts.conflicts.length, 2);
  const resolved = await inventoryRoute.POST(inventoryEvent('POST', { action: 'resolve', key: 'inventory.txt', connectionId }));
  assert.equal((await responseJson<{ok:boolean}>(resolved)).ok, true);
  const [resolvedObject] = await db.select().from(schema.storagePoolObjects).where(eq(schema.storagePoolObjects.objectKey, 'inventory.txt'));
  assert.equal(resolvedObject.state, 'ready');

  nextPutStatus = 400;
  const rejected = await invoke('PUT', 'virtual-pool/rejected.bin', '', 'hello');
  assert.equal(rejected.status, 400);
  assert.equal((await db.select().from(schema.storagePoolObjects).where(eq(schema.storagePoolObjects.objectKey, 'rejected.bin'))).length, 0);

  nextPutStatus = 503;
  const uncertain = await invoke('PUT', 'virtual-pool/uncertain.bin', '', 'hello');
  assert.equal(uncertain.status, 503);
  const [uncertainLocation] = await db.select().from(schema.storagePoolObjects).where(eq(schema.storagePoolObjects.objectKey, 'uncertain.bin'));
  assert.equal(uncertainLocation.state, 'pending');
  [quota] = await db.select().from(schema.quotaState).where(eq(schema.quotaState.connectionId, uncertainLocation.connectionId));
  assert.equal(Number(quota.dirty), 1);

  console.log('Passed: Drizzle pool placement, inventory scan/conflict resolution, object lifecycle, quota, multipart complete/abort, and retry-safe pending states (' + (pg ? 'PostgreSQL' : 'SQLite') + ').');
} finally {
  globalThis.fetch = originalFetch;
  database.close();
  await vite.close();
}
