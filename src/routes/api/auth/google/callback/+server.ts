import { redirect } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import { audit } from '$lib/server/audit';
import { decrypt, env, sameSecret, sessionToken, setSession } from '$lib/server/security';
import { OAUTH_COOKIE, OAUTH_COOKIE_PATH, exchangeCode, googleConfig, validateIdToken } from '$lib/server/google-oauth';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async event => {
  const settings = env(event), { drizzle: db, schema } = settings, { users } = schema;
  const fail = (code: string): never => {
    event.cookies.delete(OAUTH_COOKIE, { path: OAUTH_COOKIE_PATH });
    throw redirect(303, `/login?error=${code}`);
  };
  const config = googleConfig(settings, event.url.origin);
  if (!config) return fail('google_unavailable');
  if (event.url.searchParams.has('error')) return fail('google_denied');

  const code = event.url.searchParams.get('code'), state = event.url.searchParams.get('state');
  const cookie = event.cookies.get(OAUTH_COOKIE);
  if (!code || !state || !cookie) return fail('google_state');
  let saved: { state: string; nonce: string; verifier: string; exp: number };
  try { saved = JSON.parse(await decrypt(cookie, settings.SESSION_SECRET)); } catch { return fail('google_state'); }
  if (typeof saved?.state !== 'string' || typeof saved.exp !== 'number' || saved.exp <= Date.now() || !sameSecret(state, saved.state)) return fail('google_state');

  let claims;
  try {
    const idToken = await exchangeCode(config, code, saved.verifier);
    claims = idToken ? validateIdToken(idToken, config, saved.nonce) : null;
  } catch { claims = null; }
  if (!claims) return fail('google_failed');

  // Identitas tetap adalah "sub"; email hanya dipakai untuk menautkan akun terdaftar saat login pertama.
  const columns = { id: users.id, sessionVersion: users.sessionVersion, disabled: users.disabled, googleSub: users.googleSub };
  let [user] = await db.select(columns).from(users).where(eq(users.googleSub, claims.sub)).limit(1);
  if (!user) {
    [user] = await db.select(columns).from(users).where(sql`lower(${users.email}) = ${claims.email}`).limit(1);
    if (user?.googleSub) return fail('google_conflict');
  }
  if (!user) return fail('google_not_registered');
  if (user.disabled) return fail('google_disabled');

  if (!user.googleSub) {
    try {
      await db.batch([
        db.update(users).set({ googleSub: claims.sub }).where(eq(users.id, user.id)),
        audit(db, schema, user.id, 'member.google_linked', user.id, { email: claims.email })
      ]);
    } catch { return fail('google_conflict'); }
  }

  event.cookies.delete(OAUTH_COOKIE, { path: OAUTH_COOKIE_PATH });
  setSession(event, await sessionToken(settings.SESSION_SECRET, user.id, user.sessionVersion));
  // Cookie sesi bersifat SameSite=Strict: redirect 303 dari navigasi lintas-situs tidak akan membawanya.
  // Halaman perantara ini memulai navigasi baru dari situs sendiri agar cookie ikut terkirim.
  return new Response('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/overview"><title>Masuk…</title><a href="/overview">Lanjutkan</a>', {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
  });
};
