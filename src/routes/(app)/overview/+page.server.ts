import { principal } from '$lib/server/security';
import { loadRecentActivity } from '$lib/server/pool-summary';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const user = await principal(event);
  if (!user) throw redirect(303, '/login');
  return { activity: await loadRecentActivity(event, user) };
};
