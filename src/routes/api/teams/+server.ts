import { error, json } from '@sveltejs/kit';
import { audit } from '$lib/server/audit';
import { env, requireAuth } from '$lib/server/security';
import { loadTeams } from '$lib/server/teams';
import type { RequestHandler } from './$types';

// Setiap pengguna hanya melihat tim tempat dia menjadi anggota; role admin tidak memberi jalan pintas.
export const GET: RequestHandler = async event => {
  const user = await requireAuth(event);
  return json(await loadTeams(env(event), user));
};

// Setiap pengguna dapat membuat tim tambahan; pembuatnya menjadi owner. Tim pribadi dibuat otomatis bersama akunnya.
export const POST: RequestHandler = async event => {
  const user = await requireAuth(event);
  const settings = env(event), db = settings.drizzle;
  const { teams, teamMembers } = settings.schema;
  const input = await event.request.json() as { name?: unknown };
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 100) throw error(400, 'Nama tim wajib diisi (maksimal 100 karakter).');
  const id = crypto.randomUUID(), createdAt = new Date().toISOString();
  await db.batch([
    db.insert(teams).values({ id, name, personal: settings.dialect === 'postgres' ? 0 : false, createdAt }),
    db.insert(teamMembers).values({ teamId: id, userId: user.id, role: 'owner', createdAt }),
    audit(db, settings.schema, user.id, 'team.created', id, { name })
  ]);
  return json({ id }, { status: 201 });
};
