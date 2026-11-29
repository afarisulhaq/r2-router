import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { eq } from 'drizzle-orm';
import { testDatabase } from './db';
import { loadModule, loadRoute, requestEvent, isHttpError, mockFetch, responseJson, type TestRequestEvent } from './helpers';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const database = testDatabase();
const { drizzle: db, schema } = database;
const pg = process.env.R2_TEST_POSTGRES === '1';
const dialect = pg ? 'postgres' : 'sqlite';
const secret = 'roles-google-drizzle-session-secret-long-enough';
const clientId = 'client-id.apps.googleusercontent.com';
const originalFetch = globalThis.fetch;
const flag = (value: boolean) => (pg ? Number(value) : value) as unknown as boolean;

type Cookie = { value: string; options?: Record<string, unknown> };
type Jar = Map<string, Cookie>;

try {
  const security = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const { sessionToken, principal, hashPassword } = security;
  const usersRoute = await loadRoute(vite, '/src/routes/api/users/+server.ts');
  const userRoute = await loadRoute(vite, '/src/routes/api/users/[id]/+server.ts');
  const passwordRoute = await loadRoute(vite, '/src/routes/api/password/+server.ts');
  const sessionRoute = await loadRoute(vite, '/src/routes/api/session/+server.ts');
  const googleStart = await loadRoute(vite, '/src/routes/api/auth/google/+server.ts');
  const googleCallback = await loadRoute(vite, '/src/routes/api/auth/google/callback/+server.ts');

  const baseEnv = (extra: Record<string, unknown> = {}) => ({
    DB: {}, SESSION_SECRET: secret, ENCRYPTION_KEY: secret, drizzle: db, schema, dialect, ...extra
  });
  const google = { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: 'client-secret' };

  const event = (path: string, options: { method?: string; body?: unknown; token?: string; env?: Record<string, unknown>; jar?: Jar } = {}): TestRequestEvent => {
    const url = new URL('https://app.example.test' + path);
    const jar = options.jar ?? new Map<string, Cookie>();
    if (options.token) jar.set('r2_session', { value: options.token });
    return requestEvent({
      url, params: {},
      platform: { env: options.env ?? baseEnv() },
      cookies: {
        get: (name: string) => jar.get(name)?.value,
        set: (name: string, value: string, opts?: Record<string, unknown>) => { jar.set(name, { value, options: opts }); },
        delete: (name: string) => { jar.delete(name); }
      },
      request: new Request(url, {
        method: options.method ?? 'GET',
        ...(options.body !== undefined ? { body: JSON.stringify(options.body), headers: { 'content-type': 'application/json' } } : {})
      })
    });
  };
  const withId = (e: TestRequestEvent, id: string) => { e.params = { id }; return e; };
  const statusOf = async (run: () => Promise<unknown>) => {
    try { const response = await run() as Response; return response.status; }
    catch (cause) { if (isHttpError(cause)) return cause.status; throw cause; }
  };
  const isRedirect = (cause: unknown): cause is { status: number; location: string } =>
    typeof cause === 'object' && cause !== null && 'status' in cause && typeof cause.status === 'number' && 'location' in cause && typeof cause.location === 'string';
  const redirectOf = async (run: () => Promise<unknown>) => {
    try { await run(); } catch (cause) { if (isRedirect(cause)) return cause; throw cause; }
    throw new Error('Expected a redirect');
  };

  // ---- Fixture: admin DB, member biasa, akun hanya-Google
  const insertUser = async (id: string, name: string, email: string, role: string, opts: { password?: string; disabled?: boolean; googleSub?: string } = {}) => {
    const hashed = opts.password ? await hashPassword(opts.password) : { hash: '', salt: '' };
    await db.insert(schema.users).values({
      id, name, email, passwordHash: hashed.hash, passwordSalt: hashed.salt, role,
      disabled: flag(!!opts.disabled), sessionVersion: 1, mustChangePassword: flag(false),
      googleSub: opts.googleSub ?? null, createdAt: new Date().toISOString()
    });
  };
  await insertUser('dbadmin', 'DB Admin', 'dbadmin@example.test', 'admin', { password: 'dbadmin-password' });
  await insertUser('plain', 'Plain Member', 'plain@example.test', 'member', { password: 'plain-password' });
  const adminToken = await sessionToken(secret, 'dbadmin', 1);
  const memberToken = await sessionToken(secret, 'plain', 1);

  // ---- Role dibaca dari DB dan menentukan hak admin
  const asAdmin = await principal(event('/', { token: adminToken }));
  assert.equal(asAdmin?.role, 'admin');
  assert.equal(asAdmin?.admin, true);
  const asMember = await principal(event('/', { token: memberToken }));
  assert.equal(asMember?.role, 'member');
  assert.equal(asMember?.admin, false);
  // Token tanpa userId (format admin bawaan lama) tidak lagi diterima
  assert.equal(await principal(event('/', { token: `${Date.now() + 60_000}.forged-signature` })), null);
  assert.equal(await principal(event('/')), null);

  assert.equal(await statusOf(() => usersRoute.GET(event('/api/users', { token: memberToken }))), 403);
  const listed = await responseJson<{ users: Record<string, unknown>[] }>(await usersRoute.GET(event('/api/users', { token: adminToken })));
  const listedAdmin = listed.users.find(row => row.id === 'dbadmin')!;
  assert.equal(listedAdmin.role, 'admin');
  assert.equal(listedAdmin.has_password, true);
  assert.equal(listedAdmin.google_linked, false);
  assert.ok(listed.users.every(row => !('passwordHash' in row) && !('googleSub' in row)), 'hash dan ID Google tidak boleh bocor');

  // ---- Membuat user: role, password opsional, validasi
  const created = await responseJson<{ id: string }>(await usersRoute.POST(event('/api/users', {
    method: 'POST', token: adminToken, body: { name: 'Google Only', email: 'Gina@Example.test', role: 'member' }
  })));
  const [gina] = await db.select().from(schema.users).where(eq(schema.users.id, created.id));
  assert.equal(gina.email, 'gina@example.test');
  assert.equal(gina.role, 'member');
  assert.equal(gina.passwordHash, '');
  assert.equal(await statusOf(() => usersRoute.POST(event('/api/users', { method: 'POST', token: adminToken, body: { name: 'X', email: 'x@example.test', role: 'owner' } }))), 400);
  assert.equal(await statusOf(() => usersRoute.POST(event('/api/users', { method: 'POST', token: adminToken, body: { name: 'X', email: 'x@example.test', password: 'short' } }))), 400);
  assert.equal(await statusOf(() => usersRoute.POST(event('/api/users', { method: 'POST', token: memberToken, body: { name: 'X', email: 'x@example.test' } }))), 403);
  const promoted = await responseJson<{ id: string }>(await usersRoute.POST(event('/api/users', {
    method: 'POST', token: adminToken, body: { name: 'Second Admin', email: 'second@example.test', password: 'second-password', role: 'admin' }
  })));
  assert.equal((await db.select().from(schema.users).where(eq(schema.users.id, promoted.id)))[0].role, 'admin');

  // Akun tanpa password tidak bisa masuk dengan password apa pun
  assert.equal(await statusOf(() => sessionRoute.POST(event('/api/session', { method: 'POST', body: { email: 'gina@example.test', password: 'anything-at-all' } }))), 401);
  assert.equal(await statusOf(() => sessionRoute.POST(event('/api/session', { method: 'POST', body: { email: 'plain@example.test', password: 'plain-password' } }))), 200);

  // ---- Ubah role: berlaku langsung, hanya nilai valid, hanya admin
  assert.equal(await statusOf(() => userRoute.PATCH(withId(event('/', { method: 'PATCH', token: adminToken, body: { role: 'owner' } }), 'plain'))), 400);
  assert.equal(await statusOf(() => userRoute.PATCH(withId(event('/', { method: 'PATCH', token: memberToken, body: { role: 'admin' } }), 'plain'))), 403);
  assert.equal(await statusOf(() => userRoute.PATCH(withId(event('/', { method: 'PATCH', token: adminToken, body: { role: 'admin' } }), 'plain'))), 200);
  assert.equal((await principal(event('/', { token: memberToken })))?.admin, true);
  assert.equal(await statusOf(() => userRoute.PATCH(withId(event('/', { method: 'PATCH', token: adminToken, body: { role: 'member' } }), 'plain'))), 200);
  assert.equal((await principal(event('/', { token: memberToken })))?.admin, false);
  const roleAudit = await db.select().from(schema.administrativeAudit).where(eq(schema.administrativeAudit.action, 'member.role_changed'));
  assert.equal(roleAudit.length, 2);

  // ---- Akun hanya-Google boleh membuat password tanpa password saat ini
  const ginaToken = await sessionToken(secret, gina.id, 1);
  assert.equal(await statusOf(() => passwordRoute.POST(event('/api/password', { method: 'POST', token: ginaToken, body: { newPassword: 'short' } }))), 400);
  assert.equal(await statusOf(() => passwordRoute.POST(event('/api/password', { method: 'POST', token: ginaToken, body: { newPassword: 'gina-new-password' } }))), 200);
  assert.equal(await statusOf(() => sessionRoute.POST(event('/api/session', { method: 'POST', body: { email: 'gina@example.test', password: 'gina-new-password' } }))), 200);
  // Setelah punya password, perubahan berikutnya wajib menyertakan password saat ini
  const ginaV2 = await sessionToken(secret, gina.id, 2);
  assert.equal(await statusOf(() => passwordRoute.POST(event('/api/password', { method: 'POST', token: ginaV2, body: { newPassword: 'another-password' } }))), 400);
  assert.equal(await statusOf(() => passwordRoute.POST(event('/api/password', { method: 'POST', token: ginaV2, body: { currentPassword: 'wrong-password', newPassword: 'another-password' } }))), 401);

  // ---- Google OAuth
  const unavailable = await redirectOf(() => googleStart.GET(event('/api/auth/google')));
  assert.equal(unavailable.status, 303);
  assert.equal(unavailable.location, '/login?error=google_unavailable');

  const begin = async () => {
    const jar: Jar = new Map();
    const redirect = await redirectOf(() => googleStart.GET(event('/api/auth/google', { env: baseEnv(google), jar })));
    const target = new URL(redirect.location);
    const stored = jar.get('r2_oauth');
    assert.ok(stored?.value);
    assert.equal(stored.options?.httpOnly, true);
    assert.equal(stored.options?.sameSite, 'lax');
    return { jar, target };
  };
  const first = await begin();
  assert.equal(first.target.origin + first.target.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  const params = first.target.searchParams;
  assert.equal(params.get('client_id'), clientId);
  assert.equal(params.get('redirect_uri'), 'https://app.example.test/api/auth/google/callback');
  assert.equal(params.get('response_type'), 'code');
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.ok(params.get('state') && params.get('nonce') && params.get('code_challenge'));
  assert.ok(!first.target.toString().includes('client-secret'));

  const b64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const idToken = (claims: Record<string, unknown>) => `${b64url({ alg: 'RS256' })}.${b64url(claims)}.signature`;
  const goodClaims = (nonce: string, extra: Record<string, unknown> = {}) => ({
    iss: 'https://accounts.google.com', aud: clientId, exp: Math.floor(Date.now() / 1000) + 600,
    nonce, sub: 'google-sub-gina', email: 'Gina@Example.test', email_verified: true, ...extra
  });
  let tokenRequest: URLSearchParams | undefined;
  const respondWith = (handler: (nonce: string) => Response) => mockFetch(async request => {
    assert.equal(request.url, 'https://oauth2.googleapis.com/token');
    tokenRequest = new URLSearchParams(await request.text());
    return handler(currentNonce);
  });
  let currentNonce = '';
  const callback = async (overrides: { state?: string | null; code?: string | null; query?: string } = {}) => {
    const { jar, target } = await begin();
    currentNonce = target.searchParams.get('nonce')!;
    const state = overrides.state === undefined ? target.searchParams.get('state') : overrides.state;
    const code = overrides.code === undefined ? 'auth-code' : overrides.code;
    const query = new URLSearchParams();
    if (state) query.set('state', state);
    if (code) query.set('code', code);
    const path = '/api/auth/google/callback?' + (overrides.query ?? query.toString());
    try {
      const response = await googleCallback.GET(event(path, { env: baseEnv(google), jar }));
      return { jar, response, redirect: null };
    } catch (cause) {
      if (!isRedirect(cause)) throw cause;
      return { jar, response: null, redirect: cause };
    }
  };
  const failedWith = (result: Awaited<ReturnType<typeof callback>>, code: string) => {
    assert.equal(result.redirect?.status, 303);
    assert.equal(result.redirect?.location, '/login?error=' + code);
    assert.equal(result.jar.has('r2_session'), false, 'tidak boleh ada sesi saat gagal');
    assert.equal(result.jar.has('r2_oauth'), false, 'cookie OAuth harus dihapus');
  };
  const okToken = () => respondWith(nonce => Response.json({ id_token: idToken(goodClaims(nonce)) }));

  // Berhasil: email dicocokkan tanpa peduli huruf besar, sub ditautkan, sesi terbit lewat halaman perantara
  okToken();
  const success = await callback();
  assert.equal(success.response?.status, 200);
  assert.match(await success.response!.text(), /url=\/overview/);
  assert.equal(success.jar.has('r2_oauth'), false);
  assert.equal(tokenRequest?.get('grant_type'), 'authorization_code');
  assert.equal(tokenRequest?.get('client_secret'), 'client-secret');
  assert.ok(tokenRequest?.get('code_verifier'));
  const session = success.jar.get('r2_session');
  assert.equal(session?.options?.sameSite, 'strict');
  assert.equal((await principal(event('/', { token: session!.value })))?.id, gina.id);
  assert.equal((await db.select().from(schema.users).where(eq(schema.users.id, gina.id)))[0].googleSub, 'google-sub-gina');
  assert.equal((await db.select().from(schema.administrativeAudit).where(eq(schema.administrativeAudit.action, 'member.google_linked'))).length, 1);

  // Login berikutnya memakai sub, walau email Google berubah
  respondWith(nonce => Response.json({ id_token: idToken(goodClaims(nonce, { email: 'renamed@example.test' })) }));
  const again = await callback();
  assert.equal(again.response?.status, 200);
  assert.equal((await principal(event('/', { token: again.jar.get('r2_session')!.value })))?.id, gina.id);

  // Email tidak terdaftar ditolak dan tidak membuat user
  const before = (await db.select().from(schema.users)).length;
  respondWith(nonce => Response.json({ id_token: idToken(goodClaims(nonce, { sub: 'stranger', email: 'stranger@example.test' })) }));
  failedWith(await callback(), 'google_not_registered');
  assert.equal((await db.select().from(schema.users)).length, before);

  // User dinonaktifkan ditolak
  await insertUser('off', 'Disabled', 'off@example.test', 'member', { disabled: true });
  respondWith(nonce => Response.json({ id_token: idToken(goodClaims(nonce, { sub: 'sub-off', email: 'off@example.test' })) }));
  failedWith(await callback(), 'google_disabled');

  // Email sudah tertaut ke akun Google lain
  await insertUser('linked', 'Linked', 'linked@example.test', 'member', { googleSub: 'someone-else' });
  respondWith(nonce => Response.json({ id_token: idToken(goodClaims(nonce, { sub: 'impostor', email: 'linked@example.test' })) }));
  failedWith(await callback(), 'google_conflict');

  // Klaim tidak valid
  respondWith(nonce => Response.json({ id_token: idToken(goodClaims(nonce, { email_verified: false })) }));
  failedWith(await callback(), 'google_failed');
  respondWith(() => Response.json({ id_token: idToken(goodClaims('wrong-nonce')) }));
  failedWith(await callback(), 'google_failed');
  respondWith(nonce => Response.json({ id_token: idToken(goodClaims(nonce, { aud: 'other-client' })) }));
  failedWith(await callback(), 'google_failed');
  respondWith(nonce => Response.json({ id_token: idToken(goodClaims(nonce, { iss: 'https://evil.example.test' })) }));
  failedWith(await callback(), 'google_failed');
  respondWith(nonce => Response.json({ id_token: idToken(goodClaims(nonce, { exp: Math.floor(Date.now() / 1000) - 10 })) }));
  failedWith(await callback(), 'google_failed');
  respondWith(() => new Response('{"error":"invalid_grant"}', { status: 400 }));
  failedWith(await callback(), 'google_failed');
  respondWith(() => Response.json({}));
  failedWith(await callback(), 'google_failed');

  // State/cookie/kode bermasalah ditolak sebelum menghubungi Google
  let reachedGoogle = false;
  mockFetch(async () => { reachedGoogle = true; return Response.json({}); });
  failedWith(await callback({ state: 'forged-state' }), 'google_state');
  failedWith(await callback({ state: null }), 'google_state');
  failedWith(await callback({ code: null }), 'google_state');
  failedWith(await callback({ query: 'error=access_denied' }), 'google_denied');
  const noCookie = await redirectOf(() => googleCallback.GET(event('/api/auth/google/callback?state=a&code=b', { env: baseEnv(google) })));
  assert.equal(noCookie.location, '/login?error=google_state');
  assert.equal(reachedGoogle, false);

  console.log('Passed: user roles, optional passwords, role changes, Google OAuth PKCE flow, account linking, and rejection paths (' + (pg ? 'PostgreSQL' : 'SQLite') + ').');
} finally {
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: originalFetch });
  database.close();
  await vite.close();
}
