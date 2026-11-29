import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { eq } from 'drizzle-orm';
import { testDatabase } from './db';
import { ensureTestAdmin } from './helpers';
import { loadModule, loadRoute, loadPage, requestEvent, mockFetch, mockFetchRaw, responseJson, isHttpError } from './helpers';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const db = testDatabase();
const originalFetch = globalThis.fetch;
try {
  const security = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const collection = await loadRoute(vite, '/src/routes/api/connections/+server.ts');
  const detail = await loadRoute(vite, '/src/routes/api/connections/[id]/+server.ts');
  const policy = await loadRoute(vite, '/src/routes/api/connections/[id]/policy/+server.ts');
  const audit = await loadRoute(vite, '/src/routes/api/audit/+server.ts');
  const secret = 'test-encryption-and-session-secret-at-least-32';
  const settings = { DB: db, drizzle: db.drizzle, schema: db.schema, dialect: db.dialect, ENCRYPTION_KEY: secret, SESSION_SECRET: secret, CLOUDFLARE_R2_POLICY_TOKEN: 'policy-token' };
  let token = await security.sessionToken(secret, await ensureTestAdmin(db));
  const adminToken = token;
  function event(method: string, path: string, input?: unknown, id?: string): import('./helpers').TestRequestEvent {
    const body = input === undefined ? undefined : JSON.stringify(input);
    return requestEvent({ platform: { env: settings }, params: { id }, cookies: { get: () => token, set: (_name: string, value: string) => token = value, delete: () => token = '' }, url: new URL('https://app.local' + path), request: new Request('https://app.local' + path, { method, body: typeof body === 'string' ? body : body === undefined ? undefined : JSON.stringify(body), headers: { origin: 'https://app.local', 'content-type': 'application/json', ...(body ? { 'content-length': String(Buffer.byteLength(typeof body === 'string' ? body : JSON.stringify(body))) } : {}) } }) });
  }

  await assert.rejects(async () => await collection.POST(event('POST', '/api/connections', { name: '', accountId: 'invalid', bucket: 'x', accessKeyId: 'a', secretAccessKey: 'b' })), (e: unknown) => isHttpError(e) && e.status === 400);
  mockFetch(async (request: Request) => {
    assert.match(request.url, /r2\.cloudflarestorage\.com/);
    return new Response('<ListBucketResult/>', { status: 200 });
  });
  const created = await responseJson<{ id: string }>(await collection.POST(event('POST', '/api/connections', { name: 'Primary bucket', accountId: 'A'.repeat(32), bucket: 'primary-bucket', jurisdiction: 'eu', accessKeyId: 'access-key', secretAccessKey: 'secret-key' })));
  const connectionId = created.id;
  const stored = await db.prepare('SELECT account_id AS accountId, jurisdiction, bucket, access_key_cipher AS accessKeyCipher, secret_key_cipher AS secretKeyCipher FROM connections WHERE id = ?').bind(connectionId).first<{ accountId: string; jurisdiction: string; bucket: string; accessKeyCipher: string; secretKeyCipher: string }>();
  assert.ok(stored);
  assert.equal(await security.decrypt(stored.accessKeyCipher, secret), 'access-key');
  assert.equal(await security.decrypt(stored.secretKeyCipher, secret), 'secret-key');
  assert.equal(stored.accountId, 'a'.repeat(32));
  const listed = await responseJson<{ id: string; permission: string }[]>(await collection.GET(event('GET', '/api/connections?include=metrics')));
  assert.equal(listed[0].id, connectionId);
  assert.equal(listed[0].permission, 'write');

  await detail.PATCH(event('PATCH', `/api/connections/${connectionId}`, { name: 'Renamed bucket', maxFileBytes: 1024, capacityWarningBytes: 2048 }, connectionId));
  const updated = await db.prepare('SELECT name, max_file_bytes AS maxFileBytes, capacity_warning_bytes AS capacityWarningBytes FROM connections WHERE id = ?').bind(connectionId).first<{ name: string; maxFileBytes: number; capacityWarningBytes: number }>();
  assert.ok(updated);
  assert.equal(updated.name, 'Renamed bucket');
  assert.equal(updated.maxFileBytes, 1024);
  assert.equal(updated.capacityWarningBytes, 2048);
  const activity = await db.prepare('SELECT action FROM activity WHERE connection_id = ?').bind(connectionId).first<{ action: string }>();
  assert.ok(activity);
  assert.equal(activity.action, 'limits.updated');
  await assert.rejects(async () => await detail.PATCH(event('PATCH', `/api/connections/${connectionId}`, { maxFileBytes: -1, capacityWarningBytes: 0 }, connectionId)), (e: unknown) => isHttpError(e) && e.status === 400);

  await db.drizzle.insert(db.schema.storagePools).values({ id: 'pool-test', name: 'pool-test', method: 'priority' });
  await db.drizzle.insert(db.schema.storagePoolMembers).values({ poolId: 'pool-test', connectionId, position: 0 });
  await assert.rejects(async () => await detail.DELETE(event('DELETE', `/api/connections/${connectionId}`, undefined, connectionId)), (e: unknown) => isHttpError(e) && e.status === 409);
  await db.drizzle.delete(db.schema.storagePoolMembers).where(eq(db.schema.storagePoolMembers.connectionId, connectionId));
  await assert.rejects(async () => await detail.DELETE(event('DELETE', `/api/connections/${connectionId}`, { physical: true, confirmation: 'wrong-name' }, connectionId)), (e: unknown) => isHttpError(e) && e.status === 400);

  const physical = { account_id: stored.accountId, jurisdiction: stored.jurisdiction, bucket: stored.bucket };
  const rules = [{ id: 'external-rule', enabled: true, prefix: 'archive/' }];
  const cloudflareCalls: { target: string; method: string; body: unknown }[] = [];
  mockFetchRaw(async (url: RequestInfo | URL, init: RequestInit = {}) => {
    const target = url instanceof Request ? url.url : String(url);
    if (target.includes('r2.cloudflarestorage.com')) return new Response('<ListBucketResult/>', { status: 200 });
    cloudflareCalls.push({ target, method: init.method ?? 'GET', body: typeof init.body === 'string' ? JSON.parse(init.body) as unknown : null });
    if (init.method === 'PUT') rules.splice(0, rules.length, ...((JSON.parse(String(init.body)) as { rules: typeof rules }).rules));
    return Response.json({ success: true, result: { rules: structuredClone(rules) } });
  });
  const getPolicy = () => policy.GET(event('GET', `/api/connections/${connectionId}/policy?kind=lifecycle`, undefined, connectionId));
  const initial = await responseJson<{ configured: boolean; external: { id: string }[]; revision: string }>(await getPolicy());
  assert.equal(initial.configured, true);
  assert.equal(initial.external[0].id, 'external-rule');
  const updateInput = { revision: initial.revision, enabled: true, prefix: 'logs/', days: 30, confirmation: stored.bucket };
  const updatedPolicy = await responseJson<{ managed: { enabled: boolean; prefix: string; days: number } }>(await policy.PUT(event('PUT', `/api/connections/${connectionId}/policy?kind=lifecycle`, updateInput, connectionId)));
  assert.equal(updatedPolicy.managed.enabled, true);
  assert.equal(updatedPolicy.managed.prefix, 'logs/');
  assert.equal(updatedPolicy.managed.days, 30);
  assert.equal(cloudflareCalls.filter(call => call.method === 'PUT').length, 1);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM bucket_policy_locks').first<{ count: number }>())?.count, 0);
  await assert.rejects(async () => await policy.PUT(event('PUT', `/api/connections/${connectionId}/policy?kind=lifecycle`, { ...updateInput, revision: 'stale' }, connectionId)), (e: unknown) => isHttpError(e) && e.status === 409);

  const lockNow = new Date(Date.now() + 60_000).toISOString();
  await db.drizzle.insert(db.schema.bucketPolicyLocks).values({ accountId: physical.account_id, jurisdiction: physical.jurisdiction, bucket: physical.bucket, policy: 'lock', owner: 'other-process', expiresAt: lockNow });
  await assert.rejects(async () => await policy.PUT(event('PUT', `/api/connections/${connectionId}/policy?kind=lock`, { ...updateInput, revision: initial.revision }, connectionId)), (e: unknown) => isHttpError(e) && e.status === 409);
  await db.drizzle.delete(db.schema.bucketPolicyLocks);

  for (let i = 0; i < 26; i++) await db.drizzle.insert(db.schema.administrativeAudit).values({ id: crypto.randomUUID(), actorId: 'admin', action: 'test.event', subject: `subject-${i}`, detail: null, createdAt: new Date(Date.now() - 60_000 + i).toISOString() });
  const firstPage = await responseJson<{ entries: { actor: string; action: string; subject: string }[]; next: string }>(await audit.GET(event('GET', '/api/audit')));
  assert.equal(firstPage.entries.length, 25);
  assert.ok(firstPage.next);
  const secondPage = await responseJson<{ entries: { actor: string; action: string; subject: string }[] }>(await audit.GET(event('GET', '/api/audit?before=' + encodeURIComponent(firstPage.next))));
  assert.equal(secondPage.entries.length, 4);
  assert.ok(firstPage.entries.every(row => row.actor === 'Admin workspace'));
  assert.ok([...firstPage.entries, ...secondPage.entries].some(row => row.action === 'connection.created' && row.subject === 'Renamed bucket'));
  assert.ok([...firstPage.entries, ...secondPage.entries].some(row => row.action === 'connection.policy_updated'));
  await assert.rejects(async () => await audit.GET(event('GET', '/api/audit?before=bad-cursor')), (e: unknown) => isHttpError(e) && e.status === 400);

  await detail.DELETE(event('DELETE', `/api/connections/${connectionId}`, undefined, connectionId));
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM connections WHERE id = ?').bind(connectionId).first<{ count: number }>())?.count, 0);
  const finalAudit = await responseJson<{ entries: { action: string }[] }>(await audit.GET(event('GET', '/api/audit')));
  assert.ok(finalAudit.entries.some(row => row.action === 'connection.deleted'));
  // Tambah account lewat token Cloudflare: bucket fisik dibuat otomatis, kredensial S3 diturunkan dari token.
  const cfCalls: { target: string; method: string; jurisdiction: string | null }[] = [];
  let s3Healthy = true;
  mockFetchRaw(async (url: RequestInfo | URL, init: RequestInit = {}) => {
    const target = url instanceof Request ? url.url : String(url);
    if (target.includes('r2.cloudflarestorage.com')) {
      if (target.includes('?uploads=')) return new Response('<ListMultipartUploadsResult><IsTruncated>false</IsTruncated></ListMultipartUploadsResult>', { status: s3Healthy ? 200 : 403 });
      if (init.method === 'DELETE') return new Response(null, { status: 204 });
      return new Response('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>', { status: s3Healthy ? 200 : 403 });
    }
    const headers = new Headers(init.headers);
    cfCalls.push({ target, method: init.method ?? 'GET', jurisdiction: headers.get('cf-r2-jurisdiction') });
    if (target.endsWith('/tokens/verify')) return Response.json({ success: true, result: { id: 'token-id-123', status: 'active' } });
    if (target.includes('/r2/buckets?')) {
      const jurisdiction = headers.get('cf-r2-jurisdiction');
      if (jurisdiction === 'fedramp') {
        return Response.json({ success: false, errors: [{ code: 10003, message: 'Access Denied' }] }, { status: 403 });
      }
      if (jurisdiction === 'fedramp-high') {
        return Response.json({ success: false, errors: [{ code: 10000, message: 'Jurisdiction unavailable for this account' }] }, { status: 400 });
      }
      const buckets = jurisdiction === 'default'
        ? [{ name: 'existing-default', jurisdiction: 'default', location: 'apac' }]
        : jurisdiction === 'eu' ? [{ name: 'existing-eu', jurisdiction: 'eu', location: 'weur' }] : [];
      return Response.json({ success: true, result: { buckets }, result_info: { cursor: undefined } });
    }
    if (target.includes('/jobs?')) return Response.json({ success: true, result: { jobs: [] } });
    return Response.json({ success: true, result: {} });
  });
  const tokenInput = { name: '', accountId: 'B'.repeat(32), apiToken: 'cf-token-value', jurisdiction: 'eu' };
  const discovered = await responseJson<{ buckets: { name: string; jurisdiction: string; connected: boolean }[] }>(
    await collection.POST(event('POST', '/api/connections', { action: 'discover', accountId: tokenInput.accountId, apiToken: tokenInput.apiToken }))
  );
  assert.deepEqual(discovered.buckets.map(bucket => [bucket.name, bucket.jurisdiction]), [
    ['existing-default', ''], ['existing-eu', 'eu']
  ]);
  const connectedExisting = await responseJson<{ id: string; bucket: string }>(await collection.POST(event('POST', '/api/connections', {
    name: 'Existing bucket', accountId: tokenInput.accountId, apiToken: tokenInput.apiToken,
    bucket: 'existing-default', jurisdiction: ''
  })));
  assert.equal(connectedExisting.bucket, 'existing-default');
  const rediscovered = await responseJson<{ buckets: { name: string; connected: boolean }[] }>(
    await collection.POST(event('POST', '/api/connections', { action: 'discover', accountId: tokenInput.accountId, apiToken: tokenInput.apiToken }))
  );
  assert.equal(rediscovered.buckets.find(bucket => bucket.name === 'existing-default')?.connected, true);
  await assert.rejects(async () => await collection.POST(event('POST', '/api/connections', {
    name: 'Duplicate bucket', accountId: tokenInput.accountId, apiToken: tokenInput.apiToken,
    bucket: 'existing-default', jurisdiction: ''
  })), (cause: unknown) => isHttpError(cause) && cause.status === 409);
  assert.ok(!cfCalls.some(call => call.method === 'POST' && call.target.endsWith('/r2/buckets')), 'connecting an existing bucket must not create another bucket');
  const provisioned = await responseJson<{ id: string; bucket: string }>(await collection.POST(event('POST', '/api/connections', tokenInput)));
  assert.match(provisioned.bucket, /^r2hub-[a-f0-9]{10}$/);
  const createCall = cfCalls.find(call => call.method === 'POST' && call.target.endsWith('/r2/buckets'));
  assert.ok(createCall);
  assert.equal(createCall.jurisdiction, 'eu');
  const derived = await db.prepare('SELECT name, jurisdiction, bucket, access_key_cipher AS accessKeyCipher, secret_key_cipher AS secretKeyCipher FROM connections WHERE id = ?').bind(provisioned.id).first<{ name: string; jurisdiction: string; bucket: string; accessKeyCipher: string; secretKeyCipher: string }>();
  assert.ok(derived);
  assert.equal(derived.name, provisioned.bucket);
  assert.equal(derived.jurisdiction, 'eu');
  assert.equal(await security.decrypt(derived.accessKeyCipher, secret), 'token-id-123');
  const expectedSecret = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cf-token-value'))), byte => byte.toString(16).padStart(2, '0')).join('');
  assert.equal(await security.decrypt(derived.secretKeyCipher, secret), expectedSecret);
  assert.ok(!JSON.stringify(derived).includes('cf-token-value'), 'API token must not be stored');
  await assert.rejects(async () => await collection.POST(event('POST', '/api/connections', { ...tokenInput, accountId: 'invalid' })), (e: unknown) => isHttpError(e) && e.status === 400);
  await assert.rejects(async () => await collection.POST(event('POST', '/api/connections', { ...tokenInput, jurisdiction: 'mars' })), (e: unknown) => isHttpError(e) && e.status === 400);

  // Jika R2 menolak kredensial baru, bucket yang baru dibuat dibersihkan dan tidak ada koneksi tersimpan.
  s3Healthy = false;
  const before = (await db.prepare('SELECT COUNT(*) AS count FROM connections').first<{ count: number }>())?.count;
  cfCalls.length = 0;
  await assert.rejects(async () => await collection.POST(event('POST', '/api/connections', { ...tokenInput, jurisdiction: '' })), (e: unknown) => isHttpError(e) && e.status === 502);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM connections').first<{ count: number }>())?.count, before);
  assert.ok(cfCalls.some(call => call.method === 'DELETE' && /\/r2\/buckets\/r2hub-/.test(call.target)), 'orphan bucket must be removed');

  // Penghapusan fisik hanya memerlukan konfirmasi nama bucket dan memakai kredensial S3 tersimpan.
  s3Healthy = true;
  const physicalConnection = await db.prepare('SELECT id FROM connections WHERE id = ?').bind(provisioned.id).first<{ id: string }>();
  assert.ok(physicalConnection);
  await assert.rejects(async () => await detail.DELETE(event('DELETE', `/api/connections/${provisioned.id}`, {
    physical: true, confirmation: 'wrong-bucket'
  }, provisioned.id)), (cause: unknown) => isHttpError(cause) && cause.status === 400);
  const deletedPhysical = await detail.DELETE(event('DELETE', `/api/connections/${provisioned.id}`, {
    physical: true, confirmation: provisioned.bucket
  }, provisioned.id));
  assert.equal(deletedPhysical.status, 200);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM connections WHERE id = ?').bind(provisioned.id).first<{ count: number }>())?.count, 0);
  assert.ok(cfCalls.every(call => !call.target.includes('/jobs')), 'physical deletion must not require Cloudflare API jobs');


  console.log(`Passed connections management and audit on ${db.dialect}.`);
} finally {
  globalThis.fetch = originalFetch;
  db.close();
  await vite.close();
}
