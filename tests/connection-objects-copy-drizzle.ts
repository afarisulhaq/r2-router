import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { eq } from 'drizzle-orm';
import { testDatabase } from './db';
import { ensureTestAdmin, ownBuckets } from './helpers';
import { loadModule, loadRoute, loadPage, requestEvent, errorStatus, mockFetch } from './helpers';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const db = testDatabase();
const originalFetch = globalThis.fetch;
try {
  const security = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const objects = await loadRoute(vite, '/src/routes/api/connections/[id]/objects/+server.ts');
  const copy = await loadRoute(vite, '/src/routes/api/connections/[id]/copy/+server.ts');
  const secret = 'connection-objects-copy-regression-secret';
  const id = 'objects-copy-regression';
  const settings = { DB: db, drizzle: db.drizzle, schema: db.schema, dialect: db.dialect, ENCRYPTION_KEY: secret, SESSION_SECRET: secret };
  const token = await security.sessionToken(secret, await ensureTestAdmin(db));
  await db.drizzle.insert(db.schema.connections).values({
    id, name: 'Objects and copy fixture', accountId: 'a'.repeat(32), bucket: id, jurisdiction: '',
    accessKeyCipher: await security.encrypt('upstream-access', secret), secretKeyCipher: await security.encrypt('upstream-secret', secret),
    createdAt: new Date().toISOString(), maxFileBytes: 100, quotaBytes: 100, quotaObjects: 10, quotaDailyWrites: 5
  });
  await db.drizzle.insert(db.schema.quotaState).values({ connectionId: id, generation: 'generation-1', dirty: (db.dialect === 'postgres' ? 0 : false) as unknown as boolean, bytes: 0, objects: 0 });
  await ownBuckets(db);
  const event = (method: string, route: string, query = '', body?: string, headers: Record<string, string> = {}): import('./helpers').TestRequestEvent => {
    const url = new URL(`https://app.local/api/connections/${id}/${route}?${query}`);
    const payload = body === undefined ? undefined : body;
    return requestEvent({ url, params: { id }, platform: { env: settings }, cookies: { get: () => token }, request: new Request(url, {
      method, body: payload, headers: { ...(payload === undefined ? {} : { 'content-length': String(new TextEncoder().encode(payload).length) }), ...headers }
    }) });
  };

  const upstream: { method: string; url: URL; headers: Headers; body: string }[] = [];
  mockFetch(async (request: Request) => {
    const body = request.body ? await request.text() : '';
    upstream.push({ method: request.method, url: new URL(request.url), headers: request.headers, body });
    if (request.method === 'GET') return new Response('<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>existing.txt</Key><Size>6</Size></Contents></ListBucketResult>');
    if (request.method === 'HEAD') return new Response(null, { headers: { 'content-length': '6', etag: '"source-etag"' } });
    if (request.method === 'PUT' && request.headers.has('x-amz-copy-source')) return new Response('<CopyObjectResult><ETag>"copied-etag"</ETag></CopyObjectResult>');
    if (request.method === 'PUT') return new Response(null, { status: 200 });
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    throw new Error(`Unexpected R2 request ${request.method}`);
  });

  const listing = await objects.GET(event('GET', 'objects', 'prefix=folder%2F&continuation-token=cursor-1'));
  assert.equal(listing.headers.get('content-type'), 'application/xml; charset=utf-8');
  assert.equal(upstream.at(-1)?.url.searchParams.get('continuation-token'), 'cursor-1');
  const download = await objects.GET(event('GET', 'objects', 'key=existing.txt'));
  assert.equal(download.headers.get('content-disposition'), "attachment; filename*=UTF-8''existing.txt");

  const uploaded = await objects.PUT(event('PUT', 'objects', 'key=folder%2Fupload.txt', 'hello', { 'content-type': 'text/plain' }));
  assert.equal(uploaded.status, 204);
  let [state] = await db.drizzle.select().from(db.schema.quotaState).where(eq(db.schema.quotaState.connectionId, id));
  assert.equal(Number(state.bytes), 5);
  assert.equal(Number(state.objects), 1);
  let [inventory] = await db.drizzle.select().from(db.schema.quotaInventory).where(eq(db.schema.quotaInventory.objectKey, 'folder/upload.txt'));
  assert.equal(Number(inventory.bytes), 5);
  assert.equal((await db.drizzle.select().from(db.schema.activity)).filter(row => row.action === 'object.uploaded').length, 1);

  assert.equal(upstream.find(row => row.method === 'PUT' && !row.headers.has('x-amz-copy-source'))?.headers.get('if-none-match'), '*');
  await copy.POST(event('POST', 'copy', '', JSON.stringify({ source: 'existing.txt', destination: 'folder/copied.txt' }), { 'content-type': 'application/json' }));
  [state] = await db.drizzle.select().from(db.schema.quotaState).where(eq(db.schema.quotaState.connectionId, id));
  assert.equal(Number(state.bytes), 11);
  assert.equal(Number(state.objects), 2);
  [inventory] = await db.drizzle.select().from(db.schema.quotaInventory).where(eq(db.schema.quotaInventory.objectKey, 'folder/copied.txt'));
  assert.equal(Number(inventory.bytes), 6);
  assert.ok(upstream.some(row => row.headers.get('x-amz-copy-source-if-match') === '"source-etag"'));
  assert.ok(upstream.some(row => row.headers.get('cf-copy-destination-if-none-match') === '*'));
  assert.ok((await db.drizzle.select().from(db.schema.activity)).some(row => row.action === 'object.copied' && row.detail === 'existing.txt'));

  await objects.DELETE(event('DELETE', 'objects', 'key=folder%2Fupload.txt'));
  [state] = await db.drizzle.select().from(db.schema.quotaState).where(eq(db.schema.quotaState.connectionId, id));
  assert.equal(Number(state.bytes), 6);
  assert.equal(Number(state.objects), 1);
  assert.equal((await db.drizzle.select().from(db.schema.quotaInventory).where(eq(db.schema.quotaInventory.objectKey, 'folder/upload.txt'))).length, 0);
  assert.ok((await db.drizzle.select().from(db.schema.activity)).some(row => row.action === 'object.deleted'));
  console.log(`Passed connection object pagination, download/upload/delete, copy conditions, quota inventory and atomic activity (${db.dialect}).`);
} finally {
  globalThis.fetch = originalFetch;
  db.close();
  await vite.close();
}
