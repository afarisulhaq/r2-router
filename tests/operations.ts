import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'vite';
import { testDatabase } from './db';
import { ensureTestAdmin, ownBuckets } from './helpers';
import { loadModule, loadRoute, loadPage, requestEvent, errorStatus, mockFetch, responseJson, isHttpError } from './helpers';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const db = testDatabase();
const originalFetch = globalThis.fetch;

try {
  const { encrypt, sessionToken } = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const { dispatchNotification } = await loadModule<typeof import('../src/lib/server/notifications.ts')>(vite, '/src/lib/server/notifications.ts');
  const copy = await loadRoute(vite, '/src/routes/api/connections/[id]/copy/+server.ts');
  const policy = await loadRoute(vite, '/src/routes/api/connections/[id]/policy/+server.ts');
  const webhook = await loadRoute(vite, '/src/routes/api/notifications/webhook/+server.ts');
  const id = 'operations-fixture';
  const secret = 'operations-session-secret-longer-than-32';
  const settings = { DB: db, drizzle: db.drizzle, schema: db.schema, dialect: 'sqlite' as const, ENCRYPTION_KEY: secret, SESSION_SECRET: secret, CLOUDFLARE_R2_POLICY_TOKEN: undefined as string | undefined, R2_WEBHOOK_URL: undefined as string | undefined, R2_WEBHOOK_SECRET: undefined as string | undefined };
  const token = await sessionToken(secret, await ensureTestAdmin(db));
  await db.prepare('INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(id, id, 'a'.repeat(32), 'fixture-bucket', 'eu', await encrypt('access', secret), await encrypt('secret', secret), 'now').run();
  await ownBuckets(db);

  function event(method: string, operation: string, input?: unknown): import('./helpers').TestRequestEvent {
    const url = new URL('https://app.local/api/' + operation);
    return requestEvent({
      params: { id }, url, platform: { env: settings }, cookies: { get: () => token },
      request: new Request(url, { method, body: input === undefined ? undefined : JSON.stringify(input) })
    });
  }

  const copyEvent = () => event('POST', 'copy', { source: 'folder/hello +.txt', destination: 'copy/hello.txt' });
  let destinationExists = false;
  mockFetch(async (request: Request) => {
    const url = new URL(request.url);
    if (request.method === 'HEAD') {
      assert.equal(url.pathname, '/fixture-bucket/folder/hello%20%2B.txt');
      return new Response(null, { headers: { 'content-length': '8', etag: '"source-version"' } });
    }
    assert.equal(request.method, 'PUT');
    assert.equal(url.pathname, '/fixture-bucket/copy/hello.txt');
    assert.equal(request.headers.get('x-amz-copy-source'), '/fixture-bucket/folder/hello%20%2B.txt');
    assert.equal(request.headers.get('x-amz-copy-source-if-match'), '"source-version"');
    assert.equal(request.headers.get('cf-copy-destination-if-none-match'), '*');
    if (destinationExists) return new Response('', { status: 412 });
    destinationExists = true;
    return new Response('<CopyObjectResult><ETag>new-etag</ETag></CopyObjectResult>');
  });
  assert.equal((await copy.POST(copyEvent())).status, 201);
  await assert.rejects(async () => await copy.POST(copyEvent()), (e: unknown) => isHttpError(e) && e.status === 409);

  assert.deepEqual(await (await policy.GET(event('GET', 'policy?kind=lifecycle'))).json(), { configured: false });
  settings.CLOUDFLARE_R2_POLICY_TOKEN = 'dummy-policy-token';
  const external: { id: string; enabled: boolean; conditions: { prefix: string }; abortMultipartUploadsTransition: { condition: { maxAge: number; type: string } }; deleteObjectsTransition?: { condition: { maxAge: number; type: string } } } = { id: 'abort-old', enabled: true, conditions: { prefix: '' },
    abortMultipartUploadsTransition: { condition: { maxAge: 604800, type: 'Age' } } };
  let rules = [external];
  let updates = 0;
  mockFetch(async (request: Request) => {
    assert.ok(request.url.endsWith('/fixture-bucket/lifecycle'));
    assert.equal(request.headers.get('cf-r2-jurisdiction'), 'eu');
    assert.equal(request.headers.get('Authorization'), 'Bearer dummy-policy-token');
    if (request.method === 'PUT') {
      updates++;
      const payload = await request.json() as { rules: typeof rules };
      rules = payload.rules;
    }
    return Response.json({ success: true, result: { rules } });
  });
  const before = await responseJson<{revision:string}>(await policy.GET(event('GET', 'policy?kind=lifecycle')));
  const policyInput = { revision: before.revision, enabled: true, prefix: 'generated/', days: 14, confirmation: 'fixture-bucket' };
  await assert.rejects(async () => await policy.PUT(event('PUT', 'policy?kind=lifecycle', { ...policyInput, confirmation: '' })), (e: unknown) => isHttpError(e) && e.status === 400);
  const after = await responseJson<{managed:{days:number}}>(await policy.PUT(event('PUT', 'policy?kind=lifecycle', policyInput)));
  assert.equal(after.managed.days, 14);
  assert.deepEqual(rules[0], external);
  assert.ok(rules[1]);
  assert.equal(rules[1].deleteObjectsTransition?.condition.maxAge, 14 * 86400);
  await assert.rejects(async () => await policy.PUT(event('PUT', 'policy?kind=lifecycle', policyInput)), (e: unknown) => isHttpError(e) && e.status === 409);
  assert.equal(updates, 1);

  await dispatchNotification(settings, id, 'capacity');
  await dispatchNotification(settings, id, 'capacity');
  await dispatchNotification(settings, id, 'failure');
  assert.deepEqual(await (await webhook.GET(event('GET', 'notifications/webhook'))).json(), { configured: false, pending: 2 });
  settings.R2_WEBHOOK_URL = 'https://receiver.invalid/r2';
  settings.R2_WEBHOOK_SECRET = 'webhook-test-key-at-least-32-characters';
  const deliveries: {id:string;bucketId:string;type:string}[] = [];
  mockFetch(async (request: Request) => {
    assert.equal(request.url, settings.R2_WEBHOOK_URL);
    assert.equal(request.redirect, 'error');
    const timestamp = request.headers.get('X-R2-Timestamp');
    const signature = request.headers.get('X-R2-Signature');
    const eventId = request.headers.get('X-R2-Event-Id');
    assert.ok(timestamp && signature && eventId);
    const body = await request.text();
    const hmac = createHmac('sha256', settings.R2_WEBHOOK_SECRET as string).update(timestamp + '.' + body).digest('hex');
    assert.equal(signature, 'sha256=' + hmac);
    const payload = JSON.parse(body) as {id:string;bucketId:string;type:string};
    assert.equal(payload.id, eventId);
    assert.equal(payload.bucketId, id);
    deliveries.push(payload);
    return new Response(null, { status: payload.type === 'bucket.failure' ? 503 : 204 });
  });
  assert.deepEqual(await (await webhook.POST(event('POST', 'notifications/webhook'))).json(), { sent: 1, retry: 1 });
  assert.deepEqual(await (await webhook.POST(event('POST', 'notifications/webhook'))).json(), { sent: 0, retry: 0 });
  assert.deepEqual(await (await webhook.GET(event('GET', 'notifications/webhook'))).json(), { configured: true, pending: 1 });
  assert.equal(deliveries.length, 2);
  console.log('Passed: atomic no-overwrite copy, versioned R2 policy updates, webhook deduplication, HMAC and retry.');
} finally {
  globalThis.fetch = originalFetch;
  db.close();
  await vite.close();
}
