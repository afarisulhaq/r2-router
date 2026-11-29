import { redirect } from '@sveltejs/kit';
import { encrypt, env } from '$lib/server/security';
import { OAUTH_COOKIE, OAUTH_COOKIE_PATH, OAUTH_TTL_SECONDS, authorizationUrl, googleConfig, pkceChallenge, randomToken } from '$lib/server/google-oauth';
import type { RequestHandler } from './$types';

// Memulai login Google: simpan state/nonce/PKCE verifier di cookie terenkripsi berumur pendek.
export const GET: RequestHandler = async event => {
  const settings = env(event);
  const config = googleConfig(settings, event.url.origin);
  if (!config) throw redirect(303, '/login?error=google_unavailable');
  const state = randomToken(), nonce = randomToken(), verifier = randomToken();
  event.cookies.set(OAUTH_COOKIE, await encrypt(JSON.stringify({ state, nonce, verifier, exp: Date.now() + OAUTH_TTL_SECONDS * 1000 }), settings.SESSION_SECRET), {
    path: OAUTH_COOKIE_PATH, httpOnly: true, secure: event.url.protocol === 'https:',
    // Lax: cookie harus ikut terkirim saat Google mengarahkan kembali (navigasi lintas-situs).
    sameSite: 'lax', maxAge: OAUTH_TTL_SECONDS
  });
  throw redirect(303, authorizationUrl(config, state, nonce, await pkceChallenge(verifier)));
};
