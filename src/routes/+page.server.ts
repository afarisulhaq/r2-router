import { principal } from '$lib/server/security';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async event => {
  return { user: await principal(event) };
};
