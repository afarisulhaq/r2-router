import { redirect } from '@sveltejs/kit';
import { principal } from '$lib/server/security';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = async event => { const user = await principal(event); if (!user) throw redirect(303, '/'); return { user }; };
