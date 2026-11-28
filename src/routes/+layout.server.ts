import { principal } from '$lib/server/security';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async event => {
  const user = await principal(event);
  return { user };
};
