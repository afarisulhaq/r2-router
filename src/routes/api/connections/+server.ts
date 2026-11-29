import { error, json } from '@sveltejs/kit';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { audit } from '$lib/server/audit';
import { encrypt, env, requireAuth } from '$lib/server/security';
import { rethrowQuotaAlias } from '$lib/server/quota';
import { activeTeamIdFor } from '$lib/server/active-team';
import { userConnectionAccess } from '$lib/server/teams';
import { r2Request } from '$lib/server/r2';
import { JURISDICTIONS, provisionBucket, removeBucket } from '$lib/server/cloudflare';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async event => {
  const user = await requireAuth(event), settings = env(event), db = settings.drizzle;
  const { connections, bucketMetrics } = settings.schema;
  const includeMetrics = event.url.searchParams.get('include') === 'metrics';
  const columns = {
    id: connections.id, name: connections.name, account_id: connections.accountId,
    team_id: connections.teamId, bucket: connections.bucket, jurisdiction: connections.jurisdiction, created_at: connections.createdAt,
    max_file_bytes: connections.maxFileBytes, capacity_warning_bytes: connections.capacityWarningBytes,
    ...(includeMetrics ? { object_count: bucketMetrics.objectCount, storage_bytes: bucketMetrics.storageBytes, metrics_updated_at: bucketMetrics.updatedAt } : {}),
    permission: sql<string>`'write'`
  };
  const base = db.select(columns).from(connections);
  const withMetrics = (query: any) => includeMetrics ? query.leftJoin(bucketMetrics, eq(bucketMetrics.connectionId, connections.id)) : query;
  // Hanya bucket tim yang sedang aktif (atau `?team=`); izin tiap bucket berasal dari tim pemiliknya, termasuk untuk super admin.
  const requested = event.url.searchParams.get('team');
  const teamId = requested || await activeTeamIdFor(event, settings, user);
  if (!teamId) return json([]);
  const access = await userConnectionAccess(settings, user.id, teamId);
  if (!access.size) return json([]);
  const results = await withMetrics(base).where(inArray(connections.id, [...access.keys()])).orderBy(desc(connections.createdAt)) as { id: string; permission: string }[];
  return json(results.map(row => ({ ...row, permission: access.get(row.id) })));
};

// Bucket baru dimiliki tim: owner menghubungkannya ke tim aktif (atau `teamId` di body, bila dia owner tim itu).
async function ownedTeam(event: Parameters<RequestHandler>[0], settings: ReturnType<typeof env>, user: Awaited<ReturnType<typeof requireAuth>>, requested: unknown) {
  const { teamMembers } = settings.schema;
  const teamId = typeof requested === 'string' && requested ? requested : await activeTeamIdFor(event, settings, user);
  if (!teamId) throw error(400, 'Pilih team terlebih dahulu.');
  const [membership] = await settings.drizzle.select({ role: teamMembers.role }).from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, user.id))).limit(1);
  if (!membership) throw error(404, 'Tim tidak ditemukan.');
  if (membership.role !== 'owner') throw error(403, 'Hanya owner tim yang dapat menghubungkan bucket.');
  return teamId as string;
}

export const POST: RequestHandler = async event => {
  const user = await requireAuth(event);
  const settings = env(event), db = settings.drizzle;
  const { connections, administrativeAudit } = settings.schema;
  const input = await event.request.json() as { teamId?: string; name?: string; accountId: string; bucket?: string; jurisdiction?: string; accessKeyId?: string; secretAccessKey?: string; apiToken?: string };
  const teamId = await ownedTeam(event, settings, user, input.teamId);
  if (typeof input.apiToken === 'string') return createFromToken(user, teamId, settings, input as { name?: string; accountId: string; jurisdiction?: string; apiToken: string });
  // Jalur lama: sambungkan bucket yang sudah ada dengan kredensial S3 R2.
  const { accountId } = input;
  const [bucket, accessKeyId, secretAccessKey] = [input.bucket, input.accessKeyId, input.secretAccessKey] as string[];
  // Nama opsional (default: nama bucket). Jurisdiction yang tidak dikirim dideteksi otomatis.
  const name = typeof input.name === 'string' && input.name.trim() ? input.name : bucket;
  const candidates = input.jurisdiction === undefined ? ['', 'eu', 'fedramp'] : [input.jurisdiction];
  if (![name, accountId, bucket, accessKeyId, secretAccessKey].every(x => typeof x === 'string' && x.trim()) || !/^[a-f0-9]{32}$/i.test(accountId) || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || !candidates.every(j => ['', 'eu', 'fedramp'].includes(j))) throw error(400, 'Data koneksi tidak valid.');
  const base = {
    id: crypto.randomUUID(), teamId, name: name.trim().slice(0, 100), accountId: accountId.toLowerCase(), bucket,
    accessKeyCipher: await encrypt(accessKeyId, settings.ENCRYPTION_KEY), secretKeyCipher: await encrypt(secretAccessKey, settings.ENCRYPTION_KEY), createdAt: new Date().toISOString()
  };
  // Bucket R2 berjurisdiksi hanya terjangkau lewat endpoint jurisdiksinya, jadi coba satu per satu sampai ada yang menjawab.
  let row = { ...base, jurisdiction: candidates[0] }, firstStatus = 0;
  for (const [index, jurisdiction] of candidates.entries()) {
    row = { ...base, jurisdiction };
    let response: Response;
    try {
      response = await r2Request({ id: row.id, name: row.name, account_id: row.accountId, bucket: row.bucket, jurisdiction: row.jurisdiction, access_key_cipher: row.accessKeyCipher, secret_key_cipher: row.secretKeyCipher, created_at: row.createdAt }, settings.ENCRYPTION_KEY, 'GET', '', '?list-type=2&max-keys=1');
    } catch { throw error(502, 'Tidak dapat menghubungi R2.'); }
    if (response.ok) { firstStatus = 0; break; }
    if (index === 0) firstStatus = response.status;
    await response.body?.cancel();
    if (index === candidates.length - 1) throw error(400, `Koneksi R2 gagal (HTTP ${firstStatus}). Periksa Account ID, nama bucket, dan izin token.`);
  }
  await db.batch([
    db.insert(connections).values(row),
    audit(db, { administrativeAudit }, user.id, 'connection.created', row.id, { name: row.name, bucket: row.bucket, teamId })
  ]).catch(rethrowQuotaAlias);
  return json({ id: row.id }, { status: 201 });
};

async function createFromToken(
  user: Awaited<ReturnType<typeof requireAuth>>,
  teamId: string,
  settings: ReturnType<typeof env>,
  input: { name?: string; accountId: string; jurisdiction?: string; apiToken: string }
) {
  const db = settings.drizzle;
  const { connections, administrativeAudit } = settings.schema;
  const { accountId, apiToken } = input;
  const jurisdiction = input.jurisdiction ?? '';
  if (typeof accountId !== 'string' || !/^[a-f0-9]{32}$/i.test(accountId) || !apiToken.trim() || apiToken.length > 512 || !(JURISDICTIONS as readonly string[]).includes(jurisdiction)) throw error(400, 'Data koneksi tidak valid.');
  const account = accountId.toLowerCase();
  const token = apiToken.trim();

  const provisioned = await provisionBucket(account, token, jurisdiction);
  const row = {
    id: crypto.randomUUID(), teamId,
    name: (typeof input.name === 'string' && input.name.trim() ? input.name.trim() : provisioned.bucket).slice(0, 100),
    accountId: account, bucket: provisioned.bucket, jurisdiction,
    accessKeyCipher: await encrypt(provisioned.accessKeyId, settings.ENCRYPTION_KEY),
    secretKeyCipher: await encrypt(provisioned.secretAccessKey, settings.ENCRYPTION_KEY),
    createdAt: new Date().toISOString()
  };
  const cleanup = () => removeBucket(account, token, row.bucket, jurisdiction);

  // Kredensial S3 baru kadang butuh beberapa detik sebelum diterima R2, jadi coba ulang sebentar.
  let healthy = false;
  for (let attempt = 0; attempt < 4 && !healthy; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 700));
    try {
      const response = await r2Request({ id: row.id, name: row.name, account_id: row.accountId, bucket: row.bucket, jurisdiction, access_key_cipher: row.accessKeyCipher, secret_key_cipher: row.secretKeyCipher, created_at: row.createdAt }, settings.ENCRYPTION_KEY, 'GET', '', '?list-type=2&max-keys=1');
      healthy = response.ok;
      await response.body?.cancel();
    } catch { /* coba lagi */ }
  }
  if (!healthy) { await cleanup(); throw error(502, 'Bucket dibuat, tetapi R2 belum menerima kredensialnya. Coba lagi.'); }

  try {
    await db.batch([
      db.insert(connections).values(row),
      audit(db, { administrativeAudit }, user.id, 'connection.created', row.id, { name: row.name, bucket: row.bucket, teamId, provisioned: true })
    ]).catch(rethrowQuotaAlias);
  } catch (cause) {
    await cleanup();
    throw cause;
  }
  return json({ id: row.id, bucket: row.bucket }, { status: 201 });
}
