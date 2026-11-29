import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { testDatabase } from './db';
import { ensureTestAdmin, ownBuckets } from './helpers';
import { loadModule, loadRoute, loadPage, requestEvent, svelteRequestEvent, errorStatus, isHttpError, mockFetch, responseJson } from './helpers';
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const db = testDatabase();
try {
  const security = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const audit = await loadRoute(vite, '/src/routes/api/audit/+server.ts');
  const inbox = await loadRoute(vite, '/src/routes/api/notifications/+server.ts');
  const recipients = await loadRoute(vite, '/src/routes/api/notifications/recipients/+server.ts');
  const { dispatchNotification } = await loadModule<typeof import('../src/lib/server/notifications.ts')>(vite, '/src/lib/server/notifications.ts');
  const users = await loadRoute(vite, '/src/routes/api/users/+server.ts');
  const user = await loadRoute(vite, '/src/routes/api/users/[id]/+server.ts');
  const teamAccess = await loadRoute(vite, '/src/routes/api/teams/[id]/access/+server.ts');
  const teamMembers = await loadRoute(vite, '/src/routes/api/teams/[id]/members/+server.ts');
  const session = await loadRoute(vite, '/src/routes/api/session/+server.ts');
  const password = await loadRoute(vite, '/src/routes/api/password/+server.ts');
  const connections = await loadRoute(vite, '/src/routes/api/connections/+server.ts');
  const objects = await loadRoute(vite, '/src/routes/api/connections/[id]/objects/+server.ts');
  const analytics = await loadRoute(vite, '/src/routes/api/connections/[id]/analytics/+server.ts');
  const metrics = await loadRoute(vite, '/src/routes/api/connections/[id]/metrics/+server.ts');
  const limits = await loadRoute(vite, '/src/routes/api/connections/[id]/+server.ts');
  const hooks = await loadModule<typeof import('../src/hooks.server.ts')>(vite, '/src/hooks.server.ts');
  const secret = 'a-test-secret-that-is-longer-than-32-characters';
  const settings = { DB: db, drizzle: db.drizzle, schema: db.schema, dialect: db.dialect, ENCRYPTION_KEY: secret, SESSION_SECRET: secret, CLOUDFLARE_ANALYTICS_TOKEN: undefined as string | undefined };
  let token = await security.sessionToken(secret, await ensureTestAdmin(db));
  const adminToken = token;
  function event(method: string, path: string, input?: unknown, id?: string): import('./helpers').TestRequestEvent {
    const body = input === undefined ? undefined : typeof input === 'string' ? input : JSON.stringify(input);
    return requestEvent({ platform: { env: settings }, params: { id }, cookies: { get: () => token, set: (_name: string, value: string) => token = value, delete: () => token = '' }, url: new URL('https://app.local' + path), request: new Request('https://app.local' + path, { method, body: typeof body === 'string' ? body : body === undefined ? undefined : JSON.stringify(body), headers: { origin: 'https://app.local', 'content-type': 'application/json', ...(body ? { 'content-length': String(Buffer.byteLength(typeof body === 'string' ? body : JSON.stringify(body))) } : {}) } }) });
  }
  const seededEmail = 'admin@example.test';
  const seededId = 'dev-seed:' + seededEmail;
  const seededPassword = 'development-seed-password';
  const seededCredentials = await security.hashPassword(seededPassword);
  await db.prepare('INSERT INTO users (id, name, email, password_hash, password_salt, disabled, session_version, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(seededId, 'Seeded Admin', seededEmail, seededCredentials.hash, seededCredentials.salt, 0, 1, 1, new Date().toISOString()).run();
  token = '';
  await session.POST(event('POST', '/api/session', { email: seededEmail, password: seededPassword }));
  const seededPrincipal = await security.principal(svelteRequestEvent(event('GET', '/api/session')));
  assert.ok(seededPrincipal, 'A development-seed user ID containing a dot must authenticate');
  assert.equal(seededPrincipal.id, seededId);
  assert.equal(seededPrincipal.mustChangePassword, true);
  const seededSession = await responseJson<{ authenticated: boolean; user: { id: string } | null }>(await session.GET(event('GET', '/api/session')));
  assert.equal(seededSession.authenticated, true);
  assert.ok(seededSession.user);
  assert.equal(seededSession.user.id, seededId);
  token = adminToken;
  for (const id of ['bucket-a', 'bucket-b']) await db.prepare('INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at) VALUES (?,?,?,?,?,?,?,?)').bind(id,id,'a'.repeat(32),id,'',await security.encrypt('access',secret),await security.encrypt('secret',secret),'now').run();
  await ownBuckets(db);
  const temporary = 'temporary-test-password';
  await assert.rejects(async () => await users.POST(event('POST','/api/users',{name:'Too Short',email:'short@example.com',password:'1234567'})), (e: unknown) => isHttpError(e) && e.status === 400);
  await assert.rejects(async () => await users.POST(event('POST','/api/users',{name:'Invalid',email:'not-an-email',password:temporary})), (e: unknown) => isHttpError(e) && e.status === 400);
  const memberId = (await responseJson<{id:string}>(await users.POST(event('POST','/api/users',{name:'QA member',email:'qa@example.com',password:temporary})))).id;
  await assert.rejects(async () => await users.POST(event('POST','/api/users',{name:'Duplicate',email:'QA@Example.com',password:temporary})), (e: unknown) => isHttpError(e) && e.status === 409);
  // Bucket dimiliki tim pemiliknya: owner tim admin test mengundang member lalu memberi izin per bucket.
  const adminTeam = 'team-admin';
  await teamMembers.POST(event('POST','/api/teams/'+adminTeam+'/members',{email:'qa@example.com'},adminTeam));
  await teamAccess.PUT(event('PUT','/api/teams/'+adminTeam+'/access',{userId:memberId,access:[{connectionId:'bucket-a',permission:'read'}]},adminTeam));
  await assert.rejects(async () => await teamAccess.PUT(event('PUT','/api/teams/'+adminTeam+'/access',{userId:memberId,access:[{connectionId:'missing-bucket',permission:'write'}]},adminTeam)), (e: unknown) => isHttpError(e) && e.status === 400);
  assert.deepEqual(await db.drizzle.select().from(db.schema.teamMemberAccess).where((await import('drizzle-orm')).eq(db.schema.teamMemberAccess.userId, memberId)).then(rows => rows.map(row => row.connectionId)), ['bucket-a']);
  token = '';
  await session.POST(event('POST','/api/session',{email:'qa@example.com',password:temporary}));
  const firstToken = token;
  await assert.rejects(() => password.POST(event('POST','/api/password',{currentPassword:temporary,newPassword:'1234567'})), (e: unknown) => isHttpError(e) && e.status === 400);
  const principal = await security.principal(svelteRequestEvent(event('GET','/api/session')));
  assert.ok(principal);
  assert.equal(principal.mustChangePassword, false);
  const beforePasswordChange = await responseJson<{id:string}[]>(await connections.GET(event('GET','/api/connections?team=team-admin')));
  assert.deepEqual(beforePasswordChange.map(row=>row.id),['bucket-a']);
  await password.POST(event('POST','/api/password',{currentPassword:temporary,newPassword:'changed-test-password'}));
  assert.notEqual(token,firstToken);
  const memberToken = token;
  token = firstToken;
  assert.equal(await security.principal(svelteRequestEvent(event('GET','/api/session'))),null);
  token = memberToken;
  const changedMember = await db.prepare('SELECT password_hash, password_salt, session_version, must_change_password FROM users WHERE id = ?').bind(memberId).first<{password_hash:string;password_salt:string;session_version:number;must_change_password:number}>();
  assert.ok(changedMember);
  assert.equal(changedMember.session_version,2);
  assert.equal(changedMember.must_change_password,0);
  assert.equal((await security.hashPassword('changed-test-password',changedMember.password_salt)).hash,changedMember.password_hash);
  await assert.rejects(()=>password.POST(event('POST','/api/password',{currentPassword:temporary,newPassword:'another-changed-password'})), (e: unknown) => isHttpError(e) && e.status===401);
  const visible = await responseJson<{id:string}[]>(await connections.GET(event('GET','/api/connections?team=team-admin')));
  assert.deepEqual(visible.map(row=>row.id),['bucket-a']);
  await assert.rejects(()=>objects.DELETE(event('DELETE','/api/connections/bucket-a/objects?key=file',undefined,'bucket-a')), (e: unknown) => isHttpError(e) && e.status===403);
  await assert.rejects(()=>objects.GET(event('GET','/api/connections/bucket-b/objects',undefined,'bucket-b')), (e: unknown) => isHttpError(e) && e.status===404);
  await assert.rejects(async () => await analytics.GET(event('GET', '/api/connections/bucket-b/analytics', undefined, 'bucket-b')), (e: unknown) => isHttpError(e) && e.status === 404);
  await assert.rejects(()=>users.GET(event('GET','/api/users')), (e: unknown) => isHttpError(e) && e.status===403);
  token = adminToken;
  const resetId = (await responseJson<{id:string}>(await users.POST(event('POST','/api/users',{name:'Reset QA',email:'reset@example.com',password:temporary})))).id;
  token = '';
  await session.POST(event('POST','/api/session',{email:'reset@example.com',password:temporary}));
  const beforeResetToken = token;
  token = adminToken;
  await user.PATCH(event('PATCH','/api/users/'+resetId,{password:'admin-reset-password'} ,resetId));
  const resetRow = await db.prepare('SELECT password_hash, password_salt, session_version, must_change_password FROM users WHERE id = ?').bind(resetId).first<{password_hash:string;password_salt:string;session_version:number;must_change_password:number}>();
  assert.ok(resetRow);
  assert.equal(resetRow.session_version, 2);
  assert.equal(resetRow.must_change_password, 0);
  assert.equal((await security.hashPassword('admin-reset-password', resetRow.password_salt)).hash, resetRow.password_hash);
  token = beforeResetToken;
  assert.equal(await security.principal(svelteRequestEvent(event('GET','/api/session'))), null);
  token = adminToken;
  await user.PATCH(event('PATCH','/api/users/'+memberId,{disabled:true},memberId));
  token = memberToken;
  assert.equal(await security.principal(svelteRequestEvent(event('GET','/api/session'))),null);
  token = adminToken;
  await user.PATCH(event('PATCH','/api/users/'+memberId,{disabled:false},memberId));
  token = memberToken;
  assert.equal(await security.principal(svelteRequestEvent(event('GET','/api/session'))),null);
  token = adminToken;
  let page = 0;
  mockFetch(async () => new Response(page++ === 0 ? '<ListBucketResult><Contents><Size>12</Size></Contents><IsTruncated>true</IsTruncated><NextContinuationToken>next</NextContinuationToken></ListBucketResult>' : '<ListBucketResult><Contents><Size>20</Size></Contents><Contents><Size>30</Size></Contents><IsTruncated>false</IsTruncated></ListBucketResult>'));
  let state = await responseJson<{metrics:{scanning:number|boolean;storage_bytes:number;object_count:number}}>(await metrics.POST(event('POST','/api/connections/bucket-a/metrics',undefined,'bucket-a')));
  assert.equal(state.metrics.scanning, db.dialect === 'postgres' ? 1 : true);
  state = await responseJson<{metrics:{scanning:number|boolean;storage_bytes:number;object_count:number}}>(await metrics.POST(event('POST','/api/connections/bucket-a/metrics',undefined,'bucket-a')));
  assert.equal(state.metrics.scanning, db.dialect === 'postgres' ? 0 : false); assert.equal(state.metrics.storage_bytes,62); assert.equal(state.metrics.object_count,3);
  await limits.PATCH(event('PATCH','/api/connections/bucket-a',{maxFileBytes:2,capacityWarningBytes:100},'bucket-a'));
  await assert.rejects(()=>objects.PUT(event('PUT','/api/connections/bucket-a/objects?key=file','large','bucket-a')), (e: unknown) => isHttpError(e) && e.status===413);
  await assert.rejects(()=>objects.GET(event('GET','/api/connections/bucket-a/objects?key=..%2Fbucket-b%2Ffile',undefined,'bucket-a')), (e: unknown) => isHttpError(e) && e.status===400);
  mockFetch(async () => new Response('upstream credential details', { status: 403 }));
  await assert.rejects(async () => await objects.GET(event('GET', '/api/connections/bucket-a/objects', undefined, 'bucket-a')), (e: unknown) => isHttpError(e) && e.status === 502 && /izin koneksi bucket/.test(e.body.message) && !e.body.message.includes('credential details'));
  mockFetch(async () => new Response('', { status: 404 }));
  await assert.rejects(async () => await objects.GET(event('GET', '/api/connections/bucket-a/objects?key=file', undefined, 'bucket-a')), (e: unknown) => isHttpError(e) && e.status === 404 && /Objek tidak ditemukan/.test(e.body.message));
  mockFetch(async () => { throw new TypeError('upstream network details'); });
  await assert.rejects(async () => await objects.DELETE(event('DELETE', '/api/connections/bucket-a/objects?key=file', undefined, 'bucket-a')), (e: unknown) => isHttpError(e) && e.status === 502 && /R2 tidak dapat dihubungi/.test(e.body.message));
  const analyticsEvent = () => event('GET', '/api/connections/bucket-a/analytics?days=7', undefined, 'bucket-a');
  assert.deepEqual(await (await analytics.GET(analyticsEvent())).json(), { status: 'unconfigured' });
  settings.CLOUDFLARE_ANALYTICS_TOKEN = 'test-analytics-token';
  mockFetch(async () => new Response('', { status: 401 }));
  assert.deepEqual(await (await analytics.GET(analyticsEvent())).json(), { status: 'unauthorized' });
  await db.prepare("UPDATE connections SET jurisdiction = 'eu' WHERE id = 'bucket-a'").run();
  mockFetch(async (request: Request) => {
    assert.equal(request.url, 'https://api.cloudflare.com/client/v4/graphql');
    assert.equal(request.headers.get('Authorization'), 'Bearer test-analytics-token');
    const payload = await request.json() as {variables:{account:string;bucket:string;from:string;to:string}};
    const { variables } = payload;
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
  });
  const chart = await responseJson<{status:string;operations:{label:string;value:number}[];storage:{label:string;value:number}[];downloads:{label:string;value:number}[];uploads:{label:string;value:number}[]}>(await analytics.GET(analyticsEvent()));
  assert.equal(chart.status, 'ready');
  assert.deepEqual(chart.operations, [{ label: 'GetObject', value: 4 }]);
  assert.deepEqual(chart.storage, [{ label: '2026-11-20', value: 64 }]);
  assert.deepEqual(chart.downloads, [{ label: '2026-11-20', value: 130 }]);
  assert.deepEqual(chart.uploads, [{ label: '2026-11-20', value: 70 }]);
  // Setiap pengguna mengatur notifikasinya sendiri; tidak ada daftar penerima yang dikelola admin.
  const memberSession = await security.sessionToken(secret, memberId, 4);
  await recipients.PUT(event('PUT', '/api/notifications/recipients', { capacity: true, failure: true }));
  token = memberSession;
  await recipients.PUT(event('PUT', '/api/notifications/recipients', { capacity: true, failure: false }));
  assert.deepEqual(await responseJson<{recipients:{userId:string;capacity:number;failure:number}[]}>(await recipients.GET(event('GET', '/api/notifications/recipients'))), { recipients: [{ userId: memberId, capacity: 1, failure: 0 }] });
  await assert.rejects(async () => await recipients.PUT(event('PUT', '/api/notifications/recipients', { recipients: [{ userId: 'admin', capacity: true, failure: true }] })), (e: unknown) => isHttpError(e) && e.status === 400);
  token = adminToken;
  assert.deepEqual(await responseJson<{recipients:{userId:string}[]}>(await recipients.GET(event('GET', '/api/notifications/recipients'))).then(body => body.recipients.map(row => row.userId)), ['admin']);
  await dispatchNotification(settings, 'bucket-a', 'capacity');
  await dispatchNotification(settings, 'bucket-a', 'capacity');
  await dispatchNotification(settings, 'bucket-b', 'capacity');
  const adminNotifications = await responseJson<{entries:{kind:string}[]}>(await inbox.GET(event('GET', '/api/notifications')));
  assert.equal(adminNotifications.entries.filter(entry => entry.kind === 'capacity').length, 2);
  const auditEntries = await responseJson<{entries:{action:string}[]}>(await audit.GET(event('GET', '/api/audit')));
  assert.ok(auditEntries.entries.some(entry => entry.action === 'team.member_access_updated'));
  assert.ok(auditEntries.entries.some(entry => entry.action === 'notifications.recipients_updated'));
  assert.ok(!JSON.stringify(auditEntries).includes(temporary));

  token = await security.sessionToken(secret, memberId, 4);
  await assert.rejects(async () => await audit.GET(event('GET', '/api/audit')), (e: unknown) => isHttpError(e) && e.status === 403);
  const memberNotifications = await responseJson<{entries:{bucket:string}[]}>(await inbox.GET(event('GET', '/api/notifications')));
  assert.deepEqual(memberNotifications.entries.map(entry => entry.bucket), ['bucket-a']);
  await inbox.PATCH(event('PATCH', '/api/notifications'));
  const readInbox = await responseJson<{entries:{readAt:string|null}[]}>(await inbox.GET(event('GET', '/api/notifications')));
  assert.ok(readInbox.entries[0]?.readAt);
  await db.prepare('DELETE FROM team_member_access WHERE user_id = ?').bind(memberId).run();
  assert.deepEqual((await responseJson<{entries:unknown[]}>(await inbox.GET(event('GET', '/api/notifications')))).entries, []);
  token = adminToken;
  const crossOrigin = event('POST','/api/connections',{}); crossOrigin.request.headers.set('origin','https://other.local');
  await assert.rejects(async () => await hooks.handle({event:svelteRequestEvent(crossOrigin),resolve:async () => new Response('ok')}), (e: unknown) => isHttpError(e) && e.status===403);
  let limited = false;
  for (let i=0;i<31;i++) { try { await session.POST(event('POST','/api/session',{email:'admin',password:'wrong'})); } catch(cause: unknown) { if(errorStatus(cause)===429) limited=true; } }
  assert.equal(limited,true);
  console.log('Passed: member onboarding, password rotation, bucket isolation, read-only access, session revocation, paginated metrics, limits, path validation, CSRF, and login throttling.');
} finally { db.close(); await vite.close(); }
