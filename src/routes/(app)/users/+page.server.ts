import { env, requireAdmin } from '$lib/server/security';
import { loadAccounts } from '$lib/server/users';
import type { PageServerLoad } from './$types';

// Halaman akun hanya untuk super admin: buat akun, nonaktifkan, reset kata sandi, ubah role. Tidak ada data bucket di sini.
export const load: PageServerLoad = async event => {
  const admin = await requireAdmin(event);
  return { meId: admin.id, accounts: await loadAccounts(env(event)) };
};
