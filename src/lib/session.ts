import type { User } from '$lib/types';

export type Session = { user: User | null };

export async function loadSession(fetchFn: typeof fetch): Promise<Session> {
  try {
    const response = await fetchFn('/api/session', { headers: { accept: 'application/json' } });
    const payload = (await response.json()) as { authenticated?: boolean; user?: User | null };
    return { user: payload.authenticated ? (payload.user ?? null) : null };
  } catch {
    return { user: null };
  }
}

export async function loadConnections(fetchFn: typeof fetch) {
  const response = await fetchFn('/api/connections', { headers: { accept: 'application/json' } });
  if (!response.ok) return [];
  return (await response.json()) as import('$lib/types').Connection[];
}
