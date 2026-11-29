import { error } from '@sveltejs/kit';
import { r2Request, type Connection } from './r2';
import { asList, parseXml } from './storage';

const API = 'https://api.cloudflare.com/client/v4';
export const JURISDICTIONS = ['', 'eu', 'us', 'fedramp', 'fedramp-high'] as const;

type CloudflareEnvelope<T> = { success?: boolean; result?: T; result_info?: { cursor?: string }; errors?: { code?: number; message?: string }[] };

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
  return { ok: response.ok && payload?.success !== false, status: response.status, result: payload?.result, resultInfo: payload?.result_info, message: payload?.errors?.map(item => [item.code, item.message].filter(Boolean).join(': ')).filter(Boolean).join('; ') };
}

/**
 * Kredensial S3 R2 diturunkan dari token API: Access Key ID = ID token, Secret = SHA-256 nilai token.
 * Token ini sendiri tidak disimpan; hanya kredensial turunannya (terenkripsi oleh pemanggil).
 */
export async function deriveS3Credentials(accountId: string, apiToken: string) {
  let verified = await call<{ id?: string; status?: string }>(apiToken, `/accounts/${accountId}/tokens/verify`);
  if (!verified.ok) verified = await call(apiToken, '/user/tokens/verify');
  if (!verified.ok || !verified.result?.id) throw error(400, 'Token Cloudflare tidak valid atau tidak memiliki akses ke akun ini.');
  if (verified.result.status !== 'active') throw error(400, 'Token Cloudflare tidak aktif.');
  return { accessKeyId: verified.result.id, secretAccessKey: await sha256Hex(apiToken) };
}

export type CloudflareBucket = { name: string; jurisdiction: string; location: string | null; creationDate: string | null };

/** List every supported R2 jurisdiction and follow Cloudflare cursors. */
export async function listBuckets(accountId: string, apiToken: string) {
  await deriveS3Credentials(accountId, apiToken);
  const buckets: CloudflareBucket[] = [];
  for (const jurisdiction of JURISDICTIONS) {
    let cursor = '';
    for (let page = 0; page < 100; page++) {
      const query = new URLSearchParams({ per_page: '1000', order: 'name', direction: 'asc' });
      if (cursor) query.set('cursor', cursor);
      const response = await call<{ buckets?: { name?: string; jurisdiction?: string; location?: string; creation_date?: string }[] }>(
        apiToken, '/accounts/' + accountId + '/r2/buckets?' + query, {}, jurisdiction || 'default');
      if (!response.ok) {
        const jurisdictionLabel = jurisdiction || 'default';
        // FedRAMP jurisdictions are restricted products. Accounts without the
        // corresponding entitlement may receive 400 or 403; this must not hide
        // buckets from jurisdictions they can access.
        if ((jurisdiction === 'fedramp' || jurisdiction === 'fedramp-high') &&
          (response.status === 400 || response.status === 403)) break;
        const detail = response.message ? ` Detail Cloudflare: ${response.message}` : '';
        if (response.status === 401 || response.status === 403) {
          throw error(400, `Cloudflare menolak permintaan daftar bucket untuk jurisdiction \"${jurisdictionLabel}\" (HTTP ${response.status}). Pastikan token memiliki Workers R2 Storage Read/Write pada account yang benar.${detail}`);
        }
        throw error(502, `Gagal mengambil daftar bucket untuk jurisdiction \"${jurisdictionLabel}\" (HTTP ${response.status}).${detail}`);
      }
      for (const bucket of response.result?.buckets ?? []) {
        if (typeof bucket.name !== 'string') continue;
        buckets.push({
          name: bucket.name,
          jurisdiction: bucket.jurisdiction === 'default' ? '' : bucket.jurisdiction ?? jurisdiction,
          location: bucket.location ?? null,
          creationDate: bucket.creation_date ?? null
        });
      }
      const next = response.resultInfo?.cursor ?? '';
      if (!next) break;
      if (next === cursor || page === 99) throw error(502, 'Pagination daftar bucket Cloudflare tidak valid atau terlalu panjang.');
      cursor = next;
    }
  }
  return buckets.sort((a, b) => a.name.localeCompare(b.name) || a.jurisdiction.localeCompare(b.jurisdiction));
}

export async function provisionBucket(accountId: string, apiToken: string, jurisdiction: string) {
  const credentials = await deriveS3Credentials(accountId, apiToken);

  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(5)), byte => byte.toString(16).padStart(2, '0')).join('');
  const bucket = `r2hub-${suffix}`;
  const created = await call(apiToken, `/accounts/${accountId}/r2/buckets`, { method: 'POST', body: JSON.stringify({ name: bucket }) }, jurisdiction);
  if (!created.ok) {
    if (created.status === 401 || created.status === 403) throw error(400, 'Token tidak punya izin membuat bucket. Beri izin Workers R2 Storage: Edit pada akun ini.');
    throw error(400, `Gagal membuat bucket di Cloudflare${created.message ? `: ${created.message}` : ` (HTTP ${created.status})`}.`);
  }
  return { bucket, ...credentials };
}

/** Pembersihan best-effort saat langkah setelah pembuatan bucket gagal; bucket baru masih kosong. */
export async function removeBucket(accountId: string, apiToken: string, bucket: string, jurisdiction: string) {
  await call(apiToken, `/accounts/${accountId}/r2/buckets/${encodeURIComponent(bucket)}`, { method: 'DELETE' }, jurisdiction).catch(() => null);
}


export async function startBucketEmptyJob(accountId: string, apiToken: string, bucket: string, jurisdiction: string) {
  const base = `/accounts/${accountId}/r2/buckets/${encodeURIComponent(bucket)}/jobs`;
  for (const status of ['RUNNING', 'ENQUEUED']) {
    const existing = await call<{ jobs?: { id: string; jobType: string; status: string; prefixDelete?: { prefix: string } }[] }>(
      apiToken, `${base}?${new URLSearchParams({ jobType: 'prefixDelete', status, maxKeys: '1000' })}`, {}, jurisdiction);
    if (!existing.ok) throw error(400, existing.message ?? `Gagal memeriksa job bucket (HTTP ${existing.status}).`);
    const active = existing.result?.jobs?.find(job => job.jobType === 'prefixDelete' && job.prefixDelete?.prefix === '');
    if (active) return { id: active.id, status: active.status, jobType: active.jobType, prefix: '' };
  }
  const response = await call<{ id?: string; status?: string; jobType?: string; prefixDelete?: { prefix: string } }>(apiToken,
    base, { method: 'POST', body: JSON.stringify({ jobType: 'prefixDelete', prefix: '' }) }, jurisdiction);
  if (!response.ok || !response.result?.id) {
    throw error(400, response.message ?? `Gagal memulai penghapusan isi bucket (HTTP ${response.status}). Periksa izin token, event notification, dan bucket lock.`);
  }
  return { id: response.result.id, status: response.result.status ?? 'RUNNING', jobType: response.result.jobType, prefix: response.result.prefixDelete?.prefix };
}

export async function getBucketJob(accountId: string, apiToken: string, bucket: string, jurisdiction: string, jobId: string) {
  const response = await call<{ id?: string; status?: string; jobType?: string; prefixDelete?: { prefix: string } }>(apiToken,
    `/accounts/${accountId}/r2/buckets/${encodeURIComponent(bucket)}/jobs/${encodeURIComponent(jobId)}`,
    {}, jurisdiction);
  if (!response.ok || !response.result?.status) {
    throw error(400, response.message ?? `Gagal memeriksa proses pengosongan bucket (HTTP ${response.status}).`);
  }
  return { ...response.result, prefix: response.result.prefixDelete?.prefix };
}

/**
 * Empty and delete a bucket using the connection's stored R2 S3 credentials.
 * This avoids asking the user to re-enter the Cloudflare API token.
 */
export async function deletePhysicalBucket(connection: Connection, secret: string) {
  await abortBucketMultipartUploads(connection, secret);

  let continuationToken = '';
  for (let page = 0; page < 1000; page++) {
    const query = new URLSearchParams({ 'list-type': '2', 'encoding-type': 'url', 'max-keys': '1000' });
    if (continuationToken) query.set('continuation-token', continuationToken);
    const listed = await r2Request(connection, secret, 'GET', '', `?${query}`);
    if (!listed.ok) throw error(409, `Gagal membaca isi bucket sebelum dihapus (HTTP ${listed.status}).`);
    const result = parseXml(await listed.text()).ListBucketResult;
    if (!result) throw error(502, 'Respons daftar objek R2 tidak valid.');
    for (const item of asList<{ Key?: string }>(result.Contents)) {
      if (typeof item.Key !== 'string') continue;
      let key: string;
      try { key = decodeURIComponent(item.Key); }
      catch { throw error(502, 'Nama objek dari R2 tidak valid.'); }
      const removed = await r2Request(connection, secret, 'DELETE', key);
      if (!removed.ok && removed.status !== 404) {
        throw error(409, `Gagal menghapus objek ${key} (HTTP ${removed.status}).`);
      }
    }
    if (result.IsTruncated !== 'true') break;
    continuationToken = result.NextContinuationToken ?? '';
    if (!continuationToken || page === 999) throw error(409, 'Pagination objek R2 tidak valid atau terlalu panjang.');
  }

  const deleted = await r2Request(connection, secret, 'DELETE');
  if (!deleted.ok) throw error(409, `Gagal menghapus bucket fisik (HTTP ${deleted.status}). Pastikan bucket sudah kosong dan kredensial memiliki izin delete.`);
}


/** Remove unfinished multipart uploads before Cloudflare's bucket-empty job. */
export async function abortBucketMultipartUploads(connection: Connection, secret: string) {
  let keyMarker = '';
  let uploadIdMarker = '';
  for (let page = 0; page < 1000; page++) {
    const query = new URLSearchParams({ uploads: '' });
    if (keyMarker) query.set('key-marker', keyMarker);
    if (uploadIdMarker) query.set('upload-id-marker', uploadIdMarker);
    const response = await r2Request(connection, secret, 'GET', '', `?${query}`);
    if (!response.ok) throw error(409, `Tidak dapat memeriksa multipart upload (HTTP ${response.status}).`);
    const listing = parseXml(await response.text()).ListMultipartUploadsResult;
    if (!listing) throw error(502, 'Respons daftar multipart upload dari R2 tidak valid.');
    for (const upload of asList<{ Key: string; UploadId: string }>(listing.Upload)) {
      if (typeof upload.Key !== 'string' || typeof upload.UploadId !== 'string') throw error(502, 'Metadata multipart upload tidak valid.');
      const aborted = await r2Request(connection, secret, 'DELETE', upload.Key, `?${new URLSearchParams({ uploadId: upload.UploadId })}`);
      if (!aborted.ok && aborted.status !== 404) throw error(409, `Gagal membatalkan multipart upload untuk objek ${upload.Key} (HTTP ${aborted.status}).`);
    }
    if (listing.IsTruncated !== 'true') return;
    keyMarker = listing.NextKeyMarker ?? '';
    uploadIdMarker = listing.NextUploadIdMarker ?? '';
    if (!keyMarker && !uploadIdMarker) throw error(502, 'Cursor multipart upload tidak tersedia.');
  }
  throw error(409, 'Terlalu banyak multipart upload aktif. Batalkan sebagian terlebih dahulu.');
}
