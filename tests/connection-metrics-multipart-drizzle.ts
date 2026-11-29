import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { and, eq } from 'drizzle-orm';
import { testDatabase } from './db';
import { ensureTestAdmin, ownBuckets, grantBucket } from './helpers';
import { loadModule, loadRoute, loadPage, requestEvent, mockFetch, responseJson, isHttpError } from './helpers';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const db = testDatabase();
const originalFetch = globalThis.fetch;
try {
  const security = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const metricsRoute = await loadRoute(vite, '/src/routes/api/connections/[id]/metrics/+server.ts');
  const multipartRoute = await loadRoute(vite, '/src/routes/api/connections/[id]/multipart/+server.ts');
  const secret = 'connection-metrics-multipart-regression-secret';
  const id = 'metrics-multipart-regression';
  const settings = { DB: db, drizzle: db.drizzle, schema: db.schema, dialect: db.dialect, ENCRYPTION_KEY: secret, SESSION_SECRET: secret };
  let token = await security.sessionToken(secret, await ensureTestAdmin(db));
  const adminToken = token;
  await db.drizzle.insert(db.schema.connections).values({
    id, name: 'Metrics multipart fixture', accountId: 'a'.repeat(32), bucket: id, jurisdiction: '',
    accessKeyCipher: await security.encrypt('upstream-access', secret), secretKeyCipher: await security.encrypt('upstream-secret', secret),
    createdAt: new Date().toISOString(), maxFileBytes: 100, capacityWarningBytes: 0, quotaBytes: 100, quotaObjects: 10, quotaDailyWrites: 5
  });
  await db.drizzle.insert(db.schema.quotaState).values({ connectionId: id, generation: 'generation-1', dirty: (db.dialect === 'postgres' ? 0 : false) as unknown as boolean, bytes: 0, objects: 0 });
  await ownBuckets(db);
  const event = (method: string, route: string, query = '', body?: string | Record<string, unknown>, headers: Record<string, string> = {}, paramsId = id): import('./helpers').TestRequestEvent => {
    const url = new URL(`https://app.local/api/connections/${paramsId}/${route}?${query}`);
    const payload = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
    return requestEvent({ url, params: { id: paramsId }, platform: { env: settings }, cookies: { get: () => token }, request: new Request(url, {
      method, body: payload, headers: { ...(payload === undefined ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(payload)) }), ...headers }
    }) });
  };

  let metricPage = 0;
  mockFetch(async (request: Request) => {
    const url = new URL(request.url);
    assert.match(url.hostname, /r2\.cloudflarestorage\.com/);
    assert.equal(request.method, 'GET');
    metricPage++;
    if (!url.searchParams.has('continuation-token')) return new Response('<ListBucketResult><Contents><Size>3</Size></Contents><IsTruncated>true</IsTruncated><NextContinuationToken>metrics-next</NextContinuationToken></ListBucketResult>');
    assert.equal(url.searchParams.get('continuation-token'), 'metrics-next');
    return new Response('<ListBucketResult><Contents><Size>2</Size></Contents><Contents><Size>5</Size></Contents><IsTruncated>false</IsTruncated></ListBucketResult>');
  });
  const firstScan = await responseJson<{ metrics: Record<string, number | boolean> }>(await metricsRoute.POST(event('POST', 'metrics')));
  assert.equal(Number(firstScan.metrics.scanning), 1);
  assert.equal(Number(firstScan.metrics.scan_count), 1);
  const secondScan = await responseJson<{ metrics: Record<string, number | boolean> }>(await metricsRoute.POST(event('POST', 'metrics')));
  assert.equal(Number(secondScan.metrics.scanning), 0);
  assert.equal(Number(secondScan.metrics.object_count), 3);
  assert.equal(Number(secondScan.metrics.storage_bytes), 10);
  assert.equal(metricPage, 2);
  const metricsGet = await responseJson<{ metrics: { storage_bytes: number }; recentActivity: unknown[] }>(await metricsRoute.GET(event('GET', 'metrics')));
  assert.equal(metricsGet.metrics.storage_bytes, 10);
  assert.deepEqual(metricsGet.recentActivity, []);

  const upstreamCalls: { method: string; url: URL; headers: Headers; body: string }[] = [];
  let upstreamResponse: Response | undefined;
  mockFetch(async (request: Request) => {
    const url = new URL(request.url);
    const body = request.body ? await request.text() : '';
    upstreamCalls.push({ method: request.method, url, headers: request.headers, body });
    if (request.method === 'POST' && url.searchParams.has('uploads')) return new Response('<InitiateMultipartUploadResult><UploadId>app-upload-1</UploadId></InitiateMultipartUploadResult>');
    if (request.method === 'PUT') return new Response('', { headers: { etag: '"0123456789abcdef0123456789abcdef"' } });
    if (request.method === 'GET') return new Response('<ListPartsResult><IsTruncated>false</IsTruncated><Part><PartNumber>1</PartNumber><ETag>&quot;0123456789abcdef0123456789abcdef&quot;</ETag><Size>4</Size></Part></ListPartsResult>');
    if (request.method === 'POST' && url.searchParams.has('uploadId')) return upstreamResponse ?? new Response('<CompleteMultipartUploadResult><ETag>"complete"</ETag></CompleteMultipartUploadResult>');
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    throw new Error(`Unexpected upstream request ${request.method} ${url}`);
  });
  const initiate = await responseJson<{ uploadId: string }>(await multipartRoute.POST(event('POST', 'multipart', 'key=folder%2Ffile', { size: 4, partSize: 5 * 1024 * 1024, contentType: 'text/plain' })));
  assert.equal(initiate.uploadId, 'app-upload-1');
  assert.equal(upstreamCalls.at(-1)?.headers.get('content-type'), 'text/plain');
  const [session] = await db.drizzle.select().from(db.schema.uploadSessions).where(eq(db.schema.uploadSessions.id, 'app-upload-1'));
  assert.equal(session.source, 'app');
  assert.equal(session.status, 'uploading');
  await assert.rejects(async () => await multipartRoute.PUT(event('PUT', 'multipart', 'key=folder%2Ffile&uploadId=app-upload-1', 'bad', { 'content-type': 'application/octet-stream' })), (cause: unknown) => isHttpError(cause) && cause.status === 400);
  const etag = '"0123456789abcdef0123456789abcdef"';
  const part = await responseJson<{ etag: string }>(await multipartRoute.PUT(event('PUT', 'multipart', 'key=folder%2Ffile&uploadId=app-upload-1&partNumber=1', 'data', { 'content-type': 'application/octet-stream' })));
  assert.equal(part.etag, etag);
  const [savedPart] = await db.drizzle.select().from(db.schema.uploadParts).where(and(eq(db.schema.uploadParts.uploadId, 'app-upload-1'), eq(db.schema.uploadParts.partNumber, 1)));
  assert.equal(savedPart.sha256.length, 64);
  assert.equal(savedPart.sizeBytes, 4);
  const resumed = await responseJson<{ parts: { sha256: string; size: number }[] }>(await multipartRoute.GET(event('GET', 'multipart', 'key=folder%2Ffile&uploadId=app-upload-1')));
  assert.equal(resumed.parts[0].sha256, savedPart.sha256);
  assert.equal(resumed.parts[0].size, 4);

  const completeBody = { parts: [{ number: 1, etag }] };
  await assert.rejects(async () => await multipartRoute.POST(event('POST', 'multipart', 'key=folder%2Ffile&uploadId=app-upload-1', { parts: [{ number: 2, etag }] })), (cause: unknown) => isHttpError(cause) && cause.status === 400);
  upstreamResponse = new Response('<Error><Code>InternalError</Code></Error>');
  await assert.rejects(async () => await multipartRoute.POST(event('POST', 'multipart', 'key=folder%2Ffile&uploadId=app-upload-1', completeBody)), (cause: unknown) => isHttpError(cause) && cause.status === 502);
  assert.equal((await db.drizzle.select().from(db.schema.quotaReservations).where(eq(db.schema.quotaReservations.connectionId, id))).length, 0);
  const [uncertainState] = await db.drizzle.select().from(db.schema.quotaState).where(eq(db.schema.quotaState.connectionId, id));
  assert.equal(Number(uncertainState.dirty), 1);
  // Simulate the operator's successful reconciliation after an uncertain upstream result.
  await db.drizzle.update(db.schema.quotaState).set({ dirty: (db.dialect === 'postgres' ? 0 : false) as unknown as boolean, generation: 'generation-2' }).where(eq(db.schema.quotaState.connectionId, id));
  upstreamResponse = new Response('<CompleteMultipartUploadResult><ETag>"complete"</ETag></CompleteMultipartUploadResult>');
  await multipartRoute.POST(event('POST', 'multipart', 'key=folder%2Ffile&uploadId=app-upload-1', completeBody));
  const [completed] = await db.drizzle.select().from(db.schema.uploadSessions).where(eq(db.schema.uploadSessions.id, 'app-upload-1'));
  assert.equal(completed.status, 'completed');
  // A duplicate local upload ID must compensate by aborting the newly-created upstream upload.
  await assert.rejects(async () => await multipartRoute.POST(event('POST', 'multipart', 'key=folder%2Ffile', { size: 4, partSize: 5 * 1024 * 1024 })));
  assert.equal(upstreamCalls.at(-1)?.method, 'DELETE');
  const [quota] = await db.drizzle.select().from(db.schema.quotaState).where(eq(db.schema.quotaState.connectionId, id));
  assert.equal(Number(quota.bytes), 4);
  assert.equal(Number(quota.objects), 1);
  const [daily] = await db.drizzle.select().from(db.schema.quotaDaily).where(eq(db.schema.quotaDaily.connectionId, id));
  assert.equal(Number(daily.writes), 1);
  const [activity] = await db.drizzle.select().from(db.schema.activity).where(eq(db.schema.activity.connectionId, id));
  assert.equal(activity.action, 'object.uploaded');

  const abortId = 'abort-upload-1';
  await db.drizzle.insert(db.schema.uploadSessions).values({ id: abortId, connectionId: id, objectKey: 'abort-me', sizeBytes: 4, partSize: 5 * 1024 * 1024, createdAt: new Date().toISOString() });
  assert.equal((await multipartRoute.DELETE(event('DELETE', 'multipart', `key=abort-me&uploadId=${abortId}`))).status, 204);
  const [aborted] = await db.drizzle.select().from(db.schema.uploadSessions).where(eq(db.schema.uploadSessions.id, abortId));
  assert.equal(aborted.status, 'aborted');
  await assert.rejects(async () => await multipartRoute.GET(event('GET', 'multipart', `key=abort-me&uploadId=${abortId}`)), (cause: unknown) => isHttpError(cause) && cause.status === 404);

  await assert.rejects(async () => await multipartRoute.POST(event('POST', 'multipart', 'key=too-large', { size: 101, partSize: 5 * 1024 * 1024 })), (cause: unknown) => isHttpError(cause) && cause.status === 413);
  await db.drizzle.insert(db.schema.users).values({ id: 'metrics-member', name: 'Member', email: 'metrics-member@example.test', passwordHash: 'unused', passwordSalt: 'unused', disabled: (db.dialect === 'postgres' ? 0 : false) as unknown as boolean, sessionVersion: 1, mustChangePassword: (db.dialect === 'postgres' ? 0 : false) as unknown as boolean, createdAt: new Date().toISOString() });
  await grantBucket(db.drizzle, db.schema, db.dialect === 'postgres', 'metrics-member', id, 'read');
  token = await security.sessionToken(secret, 'metrics-member', 1);
  await metricsRoute.GET(event('GET', 'metrics'));
  await assert.rejects(async () => await multipartRoute.POST(event('POST', 'multipart', 'key=denied', { size: 4, partSize: 5 * 1024 * 1024 })), (cause: unknown) => isHttpError(cause) && cause.status === 403);
  token = adminToken;
  const metricsAfter = await responseJson<{ recentActivity: { action: string }[]; uploads: unknown[] }>(await metricsRoute.GET(event('GET', 'metrics')));
  assert.ok(metricsAfter.recentActivity.some(row => row.action === 'object.uploaded'));
  assert.equal(metricsAfter.uploads.length, 0);
  console.log(`Passed connection metrics scan lifecycle, multipart persistence/resume/cleanup, quota atomicity and permissions (${db.dialect}).`);
} finally {
  globalThis.fetch = originalFetch;
  db.close();
  await vite.close();
}
