import { requireActiveTeamOwner } from '$lib/server/active-team';
import type { PageServerLoad } from './$types';

// Daftar akun berasal dari layout (ringkasan pool); membuat koneksi lewat POST /api/connections.
// Bucket dimiliki team, jadi hanya owner team aktif yang menghubungkannya.
export const load: PageServerLoad = async event => {
  await requireActiveTeamOwner(event);
  return {};
};
