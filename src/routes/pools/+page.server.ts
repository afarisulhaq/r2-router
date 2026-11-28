import { fail } from '@sveltejs/kit';
import { env, requireAdmin } from '$lib/server/security';
import type { Actions, PageServerLoad } from './$types';

function physicalBucket(connection: { account_id: string; jurisdiction: string; bucket: string }) {
  return JSON.stringify([connection.account_id, connection.jurisdiction, connection.bucket]);
}

export const load: PageServerLoad = async event => {
  const user = await requireAdmin(event);
  const db = env(event).DB;
  const [connections, pools, members] = await Promise.all([
    db.prepare('SELECT id, name, bucket, account_id, jurisdiction FROM connections ORDER BY name, id').all<{
      id: string; name: string; bucket: string; account_id: string; jurisdiction: string;
    }>(),
    db.prepare('SELECT id, name, method FROM storage_pools ORDER BY name').all<{ id: string; name: string; method: string }>(),
    db.prepare('SELECT pool_id, connection_id FROM storage_pool_members ORDER BY position').all<{ pool_id: string; connection_id: string }>()
  ]);
  const seen = new Set<string>();
  const available = connections.results.filter(connection => {
    const key = physicalBucket(connection);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { user, connections: connections.results, available, pools: pools.results, members: members.results };
};

export const actions: Actions = {
  default: async event => {
    await requireAdmin(event);
    const form = await event.request.formData();
    const name = String(form.get('name') ?? '').trim();
    const method = String(form.get('method') ?? '');
    const ids = [...new Set(form.getAll('member').map(String).filter(Boolean))];
    if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(name)) return fail(400, { message: 'Gunakan 3–63 huruf kecil, angka, atau tanda hubung.' });
    if (!['priority', 'round-robin', 'free-space'].includes(method) || ids.length < 2) {
      return fail(400, { message: 'Pilih satu metode dan minimal dua bucket berbeda.' });
    }
    const db = env(event).DB;
    const { results } = await db.prepare('SELECT id, account_id, bucket, jurisdiction FROM connections').all<{
      id: string; account_id: string; bucket: string; jurisdiction: string;
    }>();
    const selected = results.filter(connection => ids.includes(connection.id));
    const physical = new Set(selected.map(physicalBucket));
    if (selected.length !== ids.length || physical.size !== ids.length) return fail(400, { message: 'Pilih bucket fisik yang berbeda dan masih terhubung.' });
    const id = crypto.randomUUID();
    if (await db.prepare('SELECT id FROM storage_pools WHERE name = ?').bind(name).first()) {
      return fail(409, { message: 'Nama pool sudah digunakan.' });
    }
    await db.batch([
      db.prepare('INSERT INTO storage_pools (id, name, method) VALUES (?, ?, ?)').bind(id, name, method),
      db.prepare(`INSERT INTO storage_pool_members (pool_id, connection_id, position)
        SELECT ?, json_extract(value, '$.connectionId'), CAST(json_extract(value, '$.position') AS INTEGER)
        FROM json_each(?)`).bind(id, JSON.stringify(ids.map((connectionId, position) => ({ connectionId, position }))))
    ]);
    return { message: 'Konfigurasi pool tersimpan.' };
  }
};
