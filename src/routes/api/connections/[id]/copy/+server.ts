import { json } from '@sveltejs/kit';
import { authorizeConnection } from '$lib/server/access';
import { copyObject } from '$lib/server/copy-object';
import { validateKey } from '$lib/server/storage';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async event => {
  const { user, settings, connection } = await authorizeConnection(event, true);
  const input = await event.request.json() as { source?: unknown; destination?: unknown };
  const { source, destination } = input;
  validateKey(source);
  validateKey(destination);
  await copyObject(settings.DB, settings.ENCRYPTION_KEY, connection, user.id, source, destination);
  return json({ ok: true }, { status: 201 });
};
