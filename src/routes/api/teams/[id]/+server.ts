import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { audit } from '$lib/server/audit';
import { requireTeamManager } from '$lib/server/teams';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async event => {
  const { user, settings, team } = await requireTeamManager(event, event.params.id);
  const input = await event.request.json() as { name?: unknown };
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 100) throw error(400, 'Nama tim wajib diisi (maksimal 100 karakter).');
  await settings.drizzle.batch([
    settings.drizzle.update(settings.schema.teams).set({ name }).where(eq(settings.schema.teams.id, team.id)),
    audit(settings.drizzle, settings.schema, user.id, 'team.renamed', team.id, { name })
  ]);
  return json({ ok: true });
};

// Tim pribadi tidak bisa dihapus; ia ikut hilang bersama akunnya.
export const DELETE: RequestHandler = async event => {
  const { user, settings, team } = await requireTeamManager(event, event.params.id);
  if (team.personal) throw error(400, 'Tim pribadi tidak dapat dihapus.');
  // Bucket dimiliki tim: hapus bucket-nya dulu supaya data tidak tertinggal tanpa pemilik.
  const [owned] = await settings.drizzle.select({ id: settings.schema.connections.id }).from(settings.schema.connections)
    .where(eq(settings.schema.connections.teamId, team.id)).limit(1);
  if (owned) throw error(409, 'Tim ini masih memiliki bucket. Hapus bucket-nya terlebih dahulu.');
  await settings.drizzle.batch([
    settings.drizzle.delete(settings.schema.teams).where(eq(settings.schema.teams.id, team.id)),
    audit(settings.drizzle, settings.schema, user.id, 'team.deleted', team.id, { name: team.name })
  ]);
  return json({ ok: true });
};
