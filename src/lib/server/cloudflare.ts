import { error } from '@sveltejs/kit';

const API = 'https://api.cloudflare.com/client/v4';
export const JURISDICTIONS = ['', 'eu', 'fedramp'] as const;

type CloudflareEnvelope<T> = { success?: boolean; result?: T; errors?: { message?: string }[] };

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function call<T>(token: string, path: string, init: RequestInit = {}, jurisdiction = '') {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(jurisdiction ? { 'cf-r2-jurisdiction': jurisdiction } : {})
    }
  });
  const payload = await response.json().catch(() => null) as CloudflareEnvelope<T> | null;
  return { ok: response.ok && payload?.success !== false, status: response.status, result: payload?.result, message: payload?.errors?.[0]?.message };
}

/**
 * Kredensial S3 R2 diturunkan dari token API: Access Key ID = ID token, Secret = SHA-256 nilai token.
 * Token ini sendiri tidak disimpan; hanya kredensial turunannya (terenkripsi oleh pemanggil).
 */
export async function provisionBucket(accountId: string, apiToken: string, jurisdiction: string) {
  let verified = await call<{ id?: string; status?: string }>(apiToken, `/accounts/${accountId}/tokens/verify`);
  if (!verified.ok) verified = await call(apiToken, '/user/tokens/verify');
  if (!verified.ok || !verified.result?.id) throw error(400, 'Token Cloudflare tidak valid.');
  if (verified.result.status !== 'active') throw error(400, 'Token Cloudflare tidak aktif.');

  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(5)), byte => byte.toString(16).padStart(2, '0')).join('');
  const bucket = `r2hub-${suffix}`;
  const created = await call(apiToken, `/accounts/${accountId}/r2/buckets`, { method: 'POST', body: JSON.stringify({ name: bucket }) }, jurisdiction);
  if (!created.ok) {
    if (created.status === 401 || created.status === 403) throw error(400, 'Token tidak punya izin membuat bucket. Beri izin Workers R2 Storage: Edit pada akun ini.');
    throw error(400, `Gagal membuat bucket di Cloudflare${created.message ? `: ${created.message}` : ` (HTTP ${created.status})`}.`);
  }
  return { bucket, accessKeyId: verified.result.id, secretAccessKey: await sha256Hex(apiToken) };
}

/** Pembersihan best-effort saat langkah setelah pembuatan bucket gagal; bucket baru masih kosong. */
export async function removeBucket(accountId: string, apiToken: string, bucket: string, jurisdiction: string) {
  await call(apiToken, `/accounts/${accountId}/r2/buckets/${encodeURIComponent(bucket)}`, { method: 'DELETE' }, jurisdiction).catch(() => null);
}
