import { error } from '@sveltejs/kit';
import { authorizePool } from '$lib/server/pool-access';
import { poolInventoryState } from '$lib/server/pool-keys';
import { scanEntries } from '$lib/server/pool-s3';
import type { PageServerLoad } from './$types';

const PAGE = 200;

// Penjelajah bucket virtual: tampil seperti folder biasa. Awalan (prefix) diambil dari ?prefix=, dan "/" jadi pemisah folder.
export const load: PageServerLoad = async event => {
  const { settings, pool, permission, role } = await authorizePool(event);
  const prefix = event.url.searchParams.get('prefix') ?? '';
  if (prefix && (!prefix.endsWith('/') || prefix.split('/').some(segment => segment === '.' || segment === '..') || new TextEncoder().encode(prefix).length > 1024)) {
    throw error(400, 'Folder tidak valid.');
  }
  const after = event.url.searchParams.get('after') ?? '';
  const { entries, more, last } = await scanEntries(settings, pool, { prefix, delimiter: '/', after, max: PAGE });
  const state = await poolInventoryState(settings, pool.id);
  return {
    pool: { id: pool.id, name: pool.name, method: pool.method },
    owner: role === 'owner',
    canWrite: permission === 'write',
    prefix,
    folders: entries.flatMap(entry => entry.kind === 'prefix' ? [entry.prefix] : []),
    files: entries.flatMap(entry => entry.kind === 'file' ? [{ key: entry.key, size: entry.size, modified: entry.modifiedAt }] : []),
    next: more ? last : null,
    after,
    ready: state.ready
  };
};
