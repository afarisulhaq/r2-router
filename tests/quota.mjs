import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { testDatabase } from './db.mjs';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const db = testDatabase();
const originalFetch = globalThis.fetch;
try {
  const { encrypt, sessionToken } = await vite.ssrLoadModule('/src/lib/server/security.ts');
  const { withQuotaMutation } = await vite.ssrLoadModule('/src/lib/server/quota.ts');
  const quota = await vite.ssrLoadModule('/src/routes/api/connections/[id]/quota/+server.ts');
  const objects = await vite.ssrLoadModule('/src/routes/api/connections/[id]/objects/+server.ts');
  const id = 'quota-fixture';
  const secret = 'test-quota-secret-longer-than-32-characters';
  const settings = { DB: db, ENCRYPTION_KEY: secret, SESSION_SECRET: secret };
  const token = await sessionToken(secret);
  await db.prepare('INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(id, id, 'a'.repeat(32), id, '', await encrypt('dummy-key', secret), await encrypt('dummy-secret', secret), 'now').run();

  function event(method, route = 'quota', body, key) {
    const url = new URL('https://app.local/api/connections/' + id + '/' + route);
    if (key) url.searchParams.set('key', key);
    return {
      url, params: { id }, platform: { env: settings }, cookies: { get: () => token },
      request: new Request(url, {
        method, body,
        headers: body ? { 'content-length': String(Buffer.byteLength(body)) } : {}
      })
    };
  }

  function setQuota(byteLimit, objectLimit, dailyLimit) {
    return quota.PATCH(event('PATCH', 'quota', JSON.stringify({ byteLimit, objectLimit, dailyLimit })));
  }

  await db.prepare(`INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at)
    SELECT 'alias',name,UPPER(account_id),bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at FROM connections WHERE id = ?`).bind(id).run();
  await assert.rejects(() => setQuota(12, 3, 2), e => e.status === 409);
  await db.prepare("DELETE FROM connections WHERE id = 'alias'").run();
  const update = async () => ({ value: 'stored', stored: true });
  await setQuota(12, 3, 2);
  await assert.rejects(() => db.prepare(`INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at)
    SELECT 'alias',name,UPPER(account_id),bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at FROM connections WHERE id = ?`).bind(id).run(), /R2_QUOTA_ALIAS/);
  await assert.rejects(() => withQuotaMutation(db, id, 'unscanned', 1, update), e => e.status === 409);
  globalThis.fetch = async url => {
    const token = new URL(url instanceof Request ? url.url : url).searchParams.get('continuation-token');
    return new Response(token
      ? '<ListBucketResult><Contents><Key>second</Key><Size>2</Size></Contents><IsTruncated>false</IsTruncated></ListBucketResult>'
      : '<ListBucketResult><EncodingType>url</EncodingType><Contents><Key>old%20name</Key><Size>3</Size></Contents><IsTruncated>true</IsTruncated><NextContinuationToken>next</NextContinuationToken></ListBucketResult>');
  };
  assert.equal((await (await quota.POST(event('POST'))).json()).scanning, 1);
  await assert.rejects(() => withQuotaMutation(db, id, 'during-scan', 1, update), e => e.status === 409);
  let state = await (await quota.POST(event('POST'))).json();
  assert.deepEqual([state.bytes, state.objects, state.ready], [5, 2, 1]);

  let reserved, release;
  const reservationStarted = new Promise(resolve => { reserved = resolve; });
  const proceed = new Promise(resolve => { release = resolve; });
  const first = withQuotaMutation(db, id, 'first', 6, async () => {
    reserved();
    await proceed;
    return update();
  });
  await reservationStarted;
  await assert.rejects(() => withQuotaMutation(db, id, 'another', 1, update), e => e.status === 429);
  await assert.rejects(() => withQuotaMutation(db, id, 'first', null, update), e => e.status === 409);
  release();
  assert.equal(await first, 'stored');
  await assert.rejects(() => withQuotaMutation(db, id, 'more', 2, update), e => e.status === 429);

  globalThis.fetch = async () => new Response(null, { status: 204 });
  await objects.DELETE(event('DELETE', 'objects', undefined, 'not-in-inventory'));
  await objects.DELETE(event('DELETE', 'objects', undefined, 'old name'));
  await objects.PUT(event('PUT', 'objects', 'x', 'later'));
  state = await (await quota.GET(event('GET'))).json();
  assert.deepEqual([state.bytes, state.objects, state.uploadedToday], [9, 3, 2]);
  await setQuota(12, 4, 2);
  await assert.rejects(() => withQuotaMutation(db, id, 'daily-limit', 1, update), e => e.status === 429);

  globalThis.fetch = async () => { throw new TypeError('connection interrupted'); };
  await assert.rejects(() => objects.DELETE(event('DELETE', 'objects', undefined, 'second')), e => e.status === 502);
  assert.equal((await (await quota.GET(event('GET'))).json()).ready, 0);
  await assert.rejects(() => withQuotaMutation(db, id, 'blocked', null, update), e => e.status === 409);
  await setQuota(0, 0, 0);
  assert.equal(await withQuotaMutation(db, id, 'disabled', 10, update), 'stored');
  console.log('Passed: quota reconciliation, concurrent reservations, tracked deletions, daily limits, and uncertain upstream writes.');
} finally {
  globalThis.fetch = originalFetch;
  db.close();
  await vite.close();
}
