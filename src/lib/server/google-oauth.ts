// Login Google (OpenID Connect, Authorization Code + PKCE).
// Hanya email yang sudah terdaftar di tabel users yang boleh masuk; tidak ada pendaftaran otomatis.

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const OAUTH_COOKIE = 'r2_oauth';
export const OAUTH_COOKIE_PATH = '/api/auth/google';
export const OAUTH_TTL_SECONDS = 600;

const encoder = new TextEncoder();

export interface GoogleConfig { clientId: string; clientSecret: string; redirectUri: string }
export interface GoogleClaims { sub: string; email: string }

type GoogleEnv = { GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string } | undefined;

export function googleConfig(settings: GoogleEnv, origin: string): GoogleConfig | null {
  const clientId = settings?.GOOGLE_CLIENT_ID?.trim(), clientSecret = settings?.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, redirectUri: `${origin}/api/auth/google/callback` };
}

export function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export const randomToken = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));

export async function pkceChallenge(verifier: string) {
  return base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier))));
}

export function authorizationUrl(config: GoogleConfig, state: string, nonce: string, challenge: string) {
  const url = new URL(GOOGLE_AUTH_URL);
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: 'code',
    scope: 'openid email', state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
    prompt: 'select_account'
  }).toString();
  return url.toString();
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const padded = part.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const parsed = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), c => c.charCodeAt(0))));
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
  } catch { return null; }
}

// ID token diterima langsung dari endpoint token Google lewat TLS dengan client secret, sehingga
// tanda tangan JWT tidak perlu diverifikasi ulang (dibolehkan dokumentasi Google). Klaim tetap divalidasi.
export function validateIdToken(idToken: string, config: GoogleConfig, nonce: string, now = Date.now()): GoogleClaims | null {
  const claims = decodeJwtPayload(idToken);
  if (!claims) return null;
  const { iss, aud, exp, sub, email } = claims;
  if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') return null;
  if (aud !== config.clientId || claims.nonce !== nonce) return null;
  if (typeof exp !== 'number' || exp * 1000 <= now) return null;
  if (claims.email_verified !== true && claims.email_verified !== 'true') return null;
  if (typeof sub !== 'string' || !sub || typeof email !== 'string' || !email.includes('@')) return null;
  return { sub, email: email.trim().toLowerCase() };
}

export async function exchangeCode(config: GoogleConfig, code: string, verifier: string): Promise<string | null> {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: config.clientId, client_secret: config.clientSecret,
      redirect_uri: config.redirectUri, grant_type: 'authorization_code', code_verifier: verifier
    })
  });
  if (!response.ok) return null;
  const body = await response.json().catch(() => null) as { id_token?: unknown } | null;
  return typeof body?.id_token === 'string' ? body.id_token : null;
}
