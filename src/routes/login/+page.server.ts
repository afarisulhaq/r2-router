import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// Kode error dari /api/auth/google/callback → pesan untuk pengguna.
const GOOGLE_ERRORS: Record<string, string> = {
  google_unavailable: 'Login Google belum dikonfigurasi.',
  google_denied: 'Login Google dibatalkan.',
  google_state: 'Sesi login Google kedaluwarsa. Coba lagi.',
  google_failed: 'Login Google gagal diverifikasi. Coba lagi.',
  google_not_registered: 'Email Google ini belum terdaftar. Minta admin menambahkan email Anda.',
  google_disabled: 'Akun Anda dinonaktifkan.',
  google_conflict: 'Akun ini sudah tertaut ke akun Google lain.'
};

export const load: PageServerLoad = async ({ parent, platform, url }) => {
  const { user } = await parent();
  if (user) throw redirect(303, '/overview');
  const env = platform?.env;
  return {
    googleEnabled: !!(env?.GOOGLE_CLIENT_ID?.trim() && env?.GOOGLE_CLIENT_SECRET?.trim()),
    googleError: GOOGLE_ERRORS[url.searchParams.get('error') ?? ''] ?? ''
  };
};
