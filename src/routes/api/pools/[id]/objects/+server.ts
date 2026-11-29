import { error, isHttpError } from '@sveltejs/kit';
import { authorizePool } from '$lib/server/pool-access';
import { poolInventoryState } from '$lib/server/pool-keys';
import { servePoolS3 } from '$lib/server/pool-s3';
import { validateKey } from '$lib/server/storage';
import type { RequestEvent } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

// Penjelajah bucket di UI memakai jalur yang sama dengan gateway S3 (penempatan, kuota, indeks objek),
// tetapi diautentikasi lewat sesi, bukan API key.
const WRITE_LIMIT = 16 * 1024 * 1024;

const messages: Record<number, string> = {
  403: 'Kamu hanya memiliki izin baca pada bucket ini.',
  404: 'Objek tidak ditemukan.',
  409: 'Objek dengan nama itu sudah ada atau sedang diproses.',
  429: 'Tidak ada akun R2 target yang masih punya ruang untuk file ini.',
  501: 'Operasi ini belum didukung.'
};

async function serve(event: RequestEvent, write: boolean) {
  const { settings, pool, permission } = await authorizePool(event);
  const key = event.url.searchParams.get('key');
  validateKey(key);
  const overwrite = event.url.searchParams.get('overwrite');
  if (overwrite !== null && overwrite !== '1') throw error(400, 'Parameter overwrite tidak valid.');
  if (write) {
    if (permission !== 'write') throw error(403, messages[403]);
    if (!(await poolInventoryState(settings, pool.id)).ready) throw error(409, 'Inventaris bucket belum selesai dipindai. Selesaikan pemindaian dulu.');
  }
  const url = new URL(`/s3/${encodeURIComponent(pool.name)}/${key.split('/').map(encodeURIComponent).join('/')}`, event.url.origin);
  if (overwrite === '1') url.searchParams.set('overwrite', '1');
  try {
    const response = await servePoolS3({ url, request: event.request } as unknown as RequestEvent, settings, settings.ENCRYPTION_KEY,
      { pool_id: pool.id, permission }, 'UNSIGNED-PAYLOAD');
    if (!response.ok && response.status !== 404) throw error(response.status === 412 ? 409 : response.status, messages[response.status] ?? `Permintaan gagal (HTTP ${response.status}).`);
    if (response.status === 404) throw error(404, messages[404]);
    return response;
  } catch (cause) {
    if (isHttpError(cause) && cause.body.message === 'FILE_EXISTS') throw error(409, 'FILE_EXISTS');
    if (isHttpError(cause) && messages[cause.status] && !/\s/.test(cause.body.message)) throw error(cause.status, messages[cause.status]);
    throw cause;
  }
}

// Unduh selalu sebagai lampiran: isi bucket bisa berupa HTML/SVG yang tidak boleh dieksekusi di origin aplikasi.
export const GET: RequestHandler = async event => {
  const response = await serve(event, false);
  const headers = new Headers(response.headers);
  const name = (event.url.searchParams.get('key') as string).split('/').pop() as string;
  headers.set('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
  headers.set('x-content-type-options', 'nosniff');
  headers.set('cache-control', 'private, no-store');
  return new Response(response.body, { status: response.status, headers });
};

export const PUT: RequestHandler = async event => {
  const length = Number(event.request.headers.get('content-length'));
  if (Number.isFinite(length) && length > WRITE_LIMIT) throw error(413, 'Upload lewat halaman ini maksimal 16 MiB. Untuk file lebih besar pakai S3 API.');
  await serve(event, true);
  return new Response(null, { status: 201 });
};

export const DELETE: RequestHandler = async event => {
  await serve(event, true);
  return new Response(null, { status: 204 });
};
