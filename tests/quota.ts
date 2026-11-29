import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { testDatabase } from './db';
import { ensureTestAdmin, ownBuckets } from './helpers';
import { loadModule, loadRoute, loadPage, requestEvent, errorStatus, isHttpError, mockFetch, responseJson } from './helpers';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const db = testDatabase();
const originalFetch = globalThis.fetch;
try {
  const { encrypt, sessionToken } = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const { withQuotaMutation } = await loadModule<typeof import('../src/lib/server/quota.ts')>(vite, '/src/lib/server/quota.ts');
  const quota = await loadRoute(vite, '/src/routes/api/connections/[id]/quota/+server.ts');
  const objects = await loadRoute(vite, '/src/routes/api/connections/[id]/objects/+server.ts');
  const id = 'quota-fixture';
  const secret = 'test-quota-secret-longer-than-32-characters';
  const settings = { DB: db, drizzle: db.drizzle, schema: db.schema, ENCRYPTION_KEY: secret, SESSION_SECRET: secret };
  const token = await sessionToken(secret, await ensureTestAdmin(db));
  await db.prepare('INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(id, id, 'a'.repeat(32), id, '', await encrypt('dummy-key', secret), await encrypt('dummy-secret', secret), 'now').run();
  await ownBuckets(db);

  function event(method: string, route = 'quota', body?: string, key?: string): import('./helpers').TestRequestEvent {
    const url = new URL('https://app.local/api/connections/' + id + '/' + route);
    if (key) url.searchParams.set('key', key);
    return requestEvent({
      url, params: { id }, platform: { env: settings }, cookies: { get: () => token },
      request: new Request(url, {
        method, body,
        headers: body ? { 'content-length': String(Buffer.byteLength(body)) } : {}
      })
    });
  }

  function setQuota(byteLimit: number, objectLimit: number, dailyLimit: number) {
    return quota.PATCH(event('PATCH', 'quota', JSON.stringify({ byteLimit, objectLimit, dailyLimit })));
  }

  await db.prepare(`INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at)
    SELECT 'alias',name,UPPER(account_id),bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at FROM connections WHERE id = ?`).bind(id).run();
  await assert.rejects(async () => await setQuota(12, 3, 2), (e: unknown) => isHttpError(e) && e.status === 409);
  await db.prepare("DELETE FROM connections WHERE id = 'alias'").run();
  const update = async () => ({ value: 'stored', stored: true });
  await setQuota(12, 3, 2);
  await assert.rejects(async () => await db.prepare(`INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at)
    SELECT 'alias',name,UPPER(account_id),bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at FROM connections WHERE id = ?`).bind(id).run(), /R2_QUOTA_ALIAS/);
  await assert.rejects(async () => await withQuotaMutation(settings, id, 'unscanned', 1, update), (e: unknown) => isHttpError(e) && e.status === 409);
  mockFetch(async (request: Request) => {
    const token = new URL(request.url).searchParams.get('continuation-token');
    return new Response(token
      ? '<ListBucketResult><Contents><Key>second</Key><Size>2</Size></Contents><IsTruncated>false</IsTruncated></ListBucketResult>'
      : '<ListBucketResult><EncodingType>url</EncodingType><Contents><Key>old%20name</Key><Size>3</Size></Contents><IsTruncated>true</IsTruncated><NextContinuationToken>next</NextContinuationToken></ListBucketResult>');
  });
  assert.equal((await responseJson<{scanning:number}>(await quota.POST(event('POST')))).scanning, 1);
  await assert.rejects(async () => await withQuotaMutation(settings, id, 'during-scan', 1, update), (e: unknown) => isHttpError(e) && e.status === 409);
  let state = await responseJson<{bytes:number;objects:number;ready:number;uploadedToday:number}>(await quota.POST(event('POST')));
  assert.deepEqual([state.bytes, state.objects, state.ready], [5, 2, 1]);

  let reserved!: () => void;
  let release!: () => void;
  const reservationStarted = new Promise<void>(resolve => { reserved = resolve; });
  const proceed = new Promise<void>(resolve => { release = resolve; });
  const first = withQuotaMutation(settings, id, 'first', 6, async () => {
    reserved();
    await proceed;
    return update();
  });
  await reservationStarted;
  await assert.rejects(async () => await withQuotaMutation(settings, id, 'another', 1, update), (e: unknown) => isHttpError(e) && e.status === 429);
  await assert.rejects(async () => await withQuotaMutation(settings, id, 'first', null, update), (e: unknown) => isHttpError(e) && e.status === 409);
  release();
  assert.equal(await first, 'stored');
  await assert.rejects(async () => await withQuotaMutation(settings, id, 'more', 2, update), (e: unknown) => isHttpError(e) && e.status === 429);

  mockFetch(async () => new Response(null, { status: 204 }));
  await objects.DELETE(event('DELETE', 'objects', undefined, 'not-in-inventory'));
  await objects.DELETE(event('DELETE', 'objects', undefined, 'old name'));
  await objects.PUT(event('PUT', 'objects', 'x', 'later'));
  state = await responseJson<{bytes:number;objects:number;ready:number;uploadedToday:number}>(await quota.GET(event('GET')));
  assert.deepEqual([state.bytes, state.objects, state.uploadedToday], [9, 3, 2]);
  await setQuota(12, 4, 2);
  await assert.rejects(async () => await withQuotaMutation(settings, id, 'daily-limit', 1, update), (e: unknown) => isHttpError(e) && e.status === 429);

  mockFetch(async () => { throw new TypeError('connection interrupted'); });
  await assert.rejects(async () => await objects.DELETE(event('DELETE', 'objects', undefined, 'second')), (e: unknown) => isHttpError(e) && e.status === 502);
  assert.equal((await responseJson<{ready:number}>(await quota.GET(event('GET')))).ready, 0);
  await assert.rejects(async () => await withQuotaMutation(settings, id, 'blocked', null, update), (e: unknown) => isHttpError(e) && e.status === 409);
  await setQuota(0, 0, 0);
  assert.equal(await withQuotaMutation(settings, id, 'disabled', 10, update), 'stored');
  console.log('Passed: quota reconciliation, concurrent reservations, tracked deletions, daily limits, and uncertain upstream writes.');
} finally {
  globalThis.fetch = originalFetch;
  db.close();
  await vite.close();
}
