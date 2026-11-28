import { requireAdmin } from '$lib/server/security';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = async event => { await requireAdmin(event); return {}; };
