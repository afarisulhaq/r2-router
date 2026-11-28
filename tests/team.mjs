import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { testDatabase } from './db.mjs';
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const db = testDatabase();
try {
  const security = await vite.ssrLoadModule('/src/lib/server/security.ts');
  const audit = await vite.ssrLoadModule('/src/routes/api/audit/+server.ts');
  const inbox = await vite.ssrLoadModule('/src/routes/api/notifications/+server.ts');
  const recipients = await vite.ssrLoadModule('/src/routes/api/notifications/recipients/+server.ts');
  const { dispatchNotification } = await vite.ssrLoadModule('/src/lib/server/notifications.ts');
  const users = await vite.ssrLoadModule('/src/routes/api/users/+server.ts');
  const user = await vite.ssrLoadModule('/src/routes/api/users/[id]/+server.ts');
  const session = await vite.ssrLoadModule('/src/routes/api/session/+server.ts');
  const password = await vite.ssrLoadModule('/src/routes/api/password/+server.ts');
  const connections = await vite.ssrLoadModule('/src/routes/api/connections/+server.ts');
  const objects = await vite.ssrLoadModule('/src/routes/api/connections/[id]/objects/+server.ts');
  const analytics = await vite.ssrLoadModule('/src/routes/api/connections/[id]/analytics/+server.ts');
  const metrics = await vite.ssrLoadModule('/src/routes/api/connections/[id]/metrics/+server.ts');
  const limits = await vite.ssrLoadModule('/src/routes/api/connections/[id]/+server.ts');
  const hooks = await vite.ssrLoadModule('/src/hooks.server.ts');
  const secret = 'a-test-secret-that-is-longer-than-32-characters';
  const settings = { DB: db, ENCRYPTION_KEY: secret, SESSION_SECRET: secret, APP_PASSWORD: 'admin-password-for-tests' };
  let token = await security.sessionToken(secret);
  const adminToken = token;
  function event(method, path, input, id) {
    const body = input === undefined ? undefined : typeof input === 'string' ? input : JSON.stringify(input);
    return { platform: { env: settings }, params: { id }, cookies: { get: () => token, set: (_name, value) => token = value, delete: () => token = '' }, url: new URL('https://app.local' + path), request: new Request('https://app.local' + path, { method, body, headers: { origin: 'https://app.local', 'content-type': 'application/json', ...(body ? { 'content-length': String(Buffer.byteLength(body)) } : {}) } }) };
  }
  for (const id of ['bucket-a', 'bucket-b']) await db.prepare('INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at) VALUES (?,?,?,?,?,?,?,?)').bind(id,id,'a'.repeat(32),id,'',await security.encrypt('access',secret),await security.encrypt('secret',secret),'now').run();
  const temporary = 'temporary-test-password';
  const memberId = (await (await users.POST(event('POST','/api/users',{name:'QA member',email:'qa@example.com',password:temporary}))).json()).id;
  await user.PUT(event('PUT','/api/users/'+memberId,{access:[{connectionId:'bucket-a',permission:'read'}]},memberId));
  token = '';
  await session.POST(event('POST','/api/session',{email:'qa@example.com',password:temporary}));
  const firstToken = token;
  assert.equal((await security.principal(event('GET','/api/session'))).mustChangePassword,true);
  await assert.rejects(()=>connections.GET(event('GET','/api/connections')),e=>e.status===403);
  await password.POST(event('POST','/api/password',{currentPassword:temporary,newPassword:'changed-test-password'}));
  assert.notEqual(token,firstToken);
  const memberToken = token;
  const visible = await (await connections.GET(event('GET','/api/connections'))).json();
  assert.deepEqual(visible.map(row=>row.id),['bucket-a']);
  await assert.rejects(()=>objects.DELETE(event('DELETE','/api/connections/bucket-a/objects?key=file',undefined,'bucket-a')),e=>e.status===403);
  await assert.rejects(()=>objects.GET(event('GET','/api/connections/bucket-b/objects',undefined,'bucket-b')),e=>e.status===404);
  await assert.rejects(() => analytics.GET(event('GET', '/api/connections/bucket-b/analytics', undefined, 'bucket-b')), e => e.status === 404);
  await assert.rejects(()=>users.GET(event('GET','/api/users')),e=>e.status===403);
  token = adminToken;
  await user.PATCH(event('PATCH','/api/users/'+memberId,{disabled:true},memberId));
  token = memberToken;
  assert.equal(await security.principal(event('GET','/api/session')),null);
  token = adminToken;
  await user.PATCH(event('PATCH','/api/users/'+memberId,{disabled:false},memberId));
  token = memberToken;
  assert.equal(await security.principal(event('GET','/api/session')),null);
  token = adminToken;
  let page = 0;
  globalThis.fetch = async () => new Response(page++ === 0 ? '<ListBucketResult><Contents><Size>12</Size></Contents><IsTruncated>true</IsTruncated><NextContinuationToken>next</NextContinuationToken></ListBucketResult>' : '<ListBucketResult><Contents><Size>20</Size></Contents><Contents><Size>30</Size></Contents><IsTruncated>false</IsTruncated></ListBucketResult>');
  let state = await (await metrics.POST(event('POST','/api/connections/bucket-a/metrics',undefined,'bucket-a'))).json();
  assert.equal(state.metrics.scanning,1);
  state = await (await metrics.POST(event('POST','/api/connections/bucket-a/metrics',undefined,'bucket-a'))).json();
  assert.equal(state.metrics.scanning,0); assert.equal(state.metrics.storage_bytes,62); assert.equal(state.metrics.object_count,3);
  await limits.PATCH(event('PATCH','/api/connections/bucket-a',{maxFileBytes:2,capacityWarningBytes:100},'bucket-a'));
  await assert.rejects(()=>objects.PUT(event('PUT','/api/connections/bucket-a/objects?key=file','large','bucket-a')),e=>e.status===413);
  await assert.rejects(()=>objects.GET(event('GET','/api/connections/bucket-a/objects?key=..%2Fbucket-b%2Ffile',undefined,'bucket-a')),e=>e.status===400);
  globalThis.fetch = async () => new Response('upstream credential details', { status: 403 });
  await assert.rejects(() => objects.GET(event('GET', '/api/connections/bucket-a/objects', undefined, 'bucket-a')),
    e => e.status === 502 && /izin koneksi bucket/.test(e.body.message) && !e.body.message.includes('credential details'));
  globalThis.fetch = async () => new Response('', { status: 404 });
  await assert.rejects(() => objects.GET(event('GET', '/api/connections/bucket-a/objects?key=file', undefined, 'bucket-a')),
    e => e.status === 404 && /Objek tidak ditemukan/.test(e.body.message));
  globalThis.fetch = async () => { throw new TypeError('upstream network details'); };
  await assert.rejects(() => objects.DELETE(event('DELETE', '/api/connections/bucket-a/objects?key=file', undefined, 'bucket-a')),
    e => e.status === 502 && /R2 tidak dapat dihubungi/.test(e.body.message));
  const analyticsEvent = () => event('GET', '/api/connections/bucket-a/analytics?days=7', undefined, 'bucket-a');
  assert.deepEqual(await (await analytics.GET(analyticsEvent())).json(), { status: 'unconfigured' });
  settings.CLOUDFLARE_ANALYTICS_TOKEN = 'test-analytics-token';
  globalThis.fetch = async () => new Response('', { status: 401 });
  assert.deepEqual(await (await analytics.GET(analyticsEvent())).json(), { status: 'unauthorized' });
  await db.prepare("UPDATE connections SET jurisdiction = 'eu' WHERE id = 'bucket-a'").run();
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://api.cloudflare.com/client/v4/graphql');
    assert.equal(init.headers.Authorization, 'Bearer test-analytics-token');
    const { variables } = JSON.parse(init.body);
    assert.equal(variables.account, 'a'.repeat(32));
    assert.equal(variables.bucket, 'eu_bucket-a');
    assert.equal(Date.parse(variables.to) - Date.parse(variables.from), 7 * 86_400_000);
    return Response.json({ data: { viewer: { accounts: [{
      operations: [{ sum: { requests: 4 }, dimensions: { actionType: 'GetObject' } }],
      storage: [
        { max: { payloadSize: 64 }, dimensions: { datetime: '2026-11-20T09:00:00Z' } },
        { max: { payloadSize: 32 }, dimensions: { datetime: '2026-11-20T08:00:00Z' } }
      ],
      bandwidth: [
        { sum: { bytesDownload: 100, bytesUpload: 10 }, dimensions: { datetimeHour: '2026-11-20T08:00:00Z' } },
        { sum: { bytesDownload: 30, bytesUpload: 60 }, dimensions: { datetimeHour: '2026-11-20T09:00:00Z' } }
      ]
    }] } } });
  };
  const chart = await (await analytics.GET(analyticsEvent())).json();
  assert.equal(chart.status, 'ready');
  assert.deepEqual(chart.operations, [{ label: 'GetObject', value: 4 }]);
  assert.deepEqual(chart.storage, [{ label: '2026-11-20', value: 64 }]);
  assert.deepEqual(chart.downloads, [{ label: '2026-11-20', value: 130 }]);
  assert.deepEqual(chart.uploads, [{ label: '2026-11-20', value: 70 }]);
  await recipients.PUT(event('PUT', '/api/notifications/recipients', { recipients: [
    { userId: 'admin', capacity: true, failure: true },
    { userId: memberId, capacity: true, failure: false }
  ] }));
  await dispatchNotification(db, 'bucket-a', 'capacity');
  await dispatchNotification(db, 'bucket-a', 'capacity');
  await dispatchNotification(db, 'bucket-b', 'capacity');
  const adminNotifications = await (await inbox.GET(event('GET', '/api/notifications'))).json();
  assert.equal(adminNotifications.entries.filter(entry => entry.kind === 'capacity').length, 2);
  const auditEntries = await (await audit.GET(event('GET', '/api/audit'))).json();
  assert.ok(auditEntries.entries.some(entry => entry.action === 'member.access_updated'));
  assert.ok(auditEntries.entries.some(entry => entry.action === 'notifications.recipients_updated'));
  assert.ok(!JSON.stringify(auditEntries).includes(temporary));

  token = await security.sessionToken(secret, memberId, 4);
  await assert.rejects(() => audit.GET(event('GET', '/api/audit')), e => e.status === 403);
  await assert.rejects(() => recipients.GET(event('GET', '/api/notifications/recipients')), e => e.status === 403);
  const memberNotifications = await (await inbox.GET(event('GET', '/api/notifications'))).json();
  assert.deepEqual(memberNotifications.entries.map(entry => entry.bucket), ['bucket-a']);
  await inbox.PATCH(event('PATCH', '/api/notifications'));
  assert.ok((await (await inbox.GET(event('GET', '/api/notifications'))).json()).entries[0].readAt);
  await db.prepare('DELETE FROM bucket_access WHERE user_id = ?').bind(memberId).run();
  assert.deepEqual((await (await inbox.GET(event('GET', '/api/notifications'))).json()).entries, []);
  token = adminToken;
  const crossOrigin = event('POST','/api/connections',{}); crossOrigin.request.headers.set('origin','https://other.local');
  await assert.rejects(()=>hooks.handle({event:crossOrigin,resolve:()=>new Response('ok')}),e=>e.status===403);
  let limited = false;
  for (let i=0;i<31;i++) { try { await session.POST(event('POST','/api/session',{email:'admin',password:'wrong'})); } catch(e) { if(e.status===429) limited=true; } }
  assert.equal(limited,true);
  console.log('Passed: member onboarding, password rotation, bucket isolation, read-only access, session revocation, paginated metrics, limits, path validation, CSRF, and login throttling.');
} finally { db.close(); await vite.close(); }
