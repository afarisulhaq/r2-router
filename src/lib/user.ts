import type { User } from '$lib/types';

// User dari server (+layout.server.ts / +page.server.ts) supaya sidebar terisi sejak render pertama.
export function serverUser(data: unknown): User | null {
  const value = (data as { user?: unknown } | null | undefined)?.user;
  return value && typeof value === 'object' ? (value as User) : null;
}
