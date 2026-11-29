import { error, json } from '@sveltejs/kit';
import { and, eq, lte } from 'drizzle-orm';
import { audit } from '$lib/server/audit';
import { authorizeConnectionOwner } from '$lib/server/access';
import type { Connection } from '$lib/server/r2';
import type { RequestHandler } from './$types';

type Policy = 'lifecycle' | 'lock';
type Rule = { id: string; enabled: boolean; conditions?: { prefix: string }; prefix?: string; [property: string]: unknown };

const managedId = 'r2-hub-managed';
const secondsPerDay = 86_400;

function selection(url: URL): Policy {
  const kind = url.searchParams.get('kind');
  if (kind !== 'lifecycle' && kind !== 'lock') throw error(400, 'Pilih lifecycle atau retensi.');
  return kind;
}

async function cloudflare(connection: Connection, policy: Policy, token: string, rules?: Rule[]) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(connection.account_id)}/r2/buckets/${encodeURIComponent(connection.bucket)}/${policy}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: rules ? 'PUT' : 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(connection.jurisdiction ? { 'cf-r2-jurisdiction': connection.jurisdiction } : {})
      },
      ...(rules ? { body: JSON.stringify({ rules }) } : {}),
      signal: AbortSignal.timeout(10_000)
    });
  } catch {
    throw error(502, 'Cloudflare tidak dapat dihubungi. Muat ulang aturan sebelum melanjutkan.');
  }
  if (response.status === 401 || response.status === 403) throw error(502, 'Cloudflare menolak token pengelolaan aturan R2.');
  if (!response.ok) throw error(502, 'Cloudflare menolak permintaan aturan. Periksa konfigurasi bucket dan muat ulang.');
  const payload = await response.json().catch(() => null) as { success?: boolean; result?: { rules?: Rule[] } } | null;
  if (!payload?.success) throw error(502, 'Cloudflare tidak mengonfirmasi perubahan. Muat ulang aturan.');
  if (!rules && (!payload.result || (payload.result.rules !== undefined && !Array.isArray(payload.result.rules)))) throw error(502, 'Format aturan dari Cloudflare tidak valid.');
  return payload.result?.rules ?? [];
}

async function revision(rules: Rule[]) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(rules)));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function responseFor(rules: Rule[], policy: Policy) {
  const owned = rules.find(rule => rule.id === managedId);
  const value = policy === 'lifecycle'
    ? (owned?.deleteObjectsTransition as { condition?: { maxAge?: number } } | undefined)?.condition?.maxAge
    : (owned?.condition as { maxAgeSeconds?: number } | undefined)?.maxAgeSeconds;
  return json({
    configured: true,
    revision: await revision(rules),
    managed: owned ? {
      enabled: owned.enabled, prefix: owned.conditions?.prefix ?? owned.prefix ?? '', days: typeof value === 'number' ? value / secondsPerDay : null
    } : null,
    external: rules.filter(rule => rule.id !== managedId).map(rule => ({
      id: rule.id, enabled: rule.enabled, prefix: rule.conditions?.prefix ?? rule.prefix ?? ''
    }))
  });
}

export const GET: RequestHandler = async event => {
  const { settings, connection } = await authorizeConnectionOwner(event);
  const policy = selection(event.url);
  const token = settings.CLOUDFLARE_R2_POLICY_TOKEN?.trim();
  return token ? responseFor(await cloudflare(connection, policy, token), policy) : json({ configured: false });
};

export const PUT: RequestHandler = async event => {
  const { user: admin, settings, connection } = await authorizeConnectionOwner(event);
  const db = settings.drizzle;
  const policy = selection(event.url);
  const token = settings.CLOUDFLARE_R2_POLICY_TOKEN?.trim();
  if (!token) throw error(409, 'Token pengelolaan aturan R2 belum dikonfigurasi.');
  const input = await event.request.json() as { revision?: unknown; enabled?: unknown; prefix?: unknown; days?: unknown; confirmation?: unknown };
  const { enabled, prefix, days } = input;
  if (input.confirmation !== connection.bucket) throw error(400, 'Ketik nama bucket untuk mengonfirmasi perubahan aturan.');
  if (typeof enabled !== 'boolean' || typeof prefix !== 'string' || new TextEncoder().encode(prefix).length > 1024 ||
    typeof days !== 'number' || !Number.isSafeInteger(days) || days < 1 || days > 36_500) throw error(400, 'Awalan atau jumlah hari aturan tidak valid.');
  const physicalBucket = [connection.account_id, connection.jurisdiction, connection.bucket, policy] as const;
  const owner = crypto.randomUUID();
  const now = Date.now();
  const { bucketPolicyLocks, administrativeAudit } = settings.schema;
  const nowIso = new Date(now).toISOString();
  const lock = await db.insert(bucketPolicyLocks).values({
    accountId: physicalBucket[0], jurisdiction: physicalBucket[1], bucket: physicalBucket[2], policy,
    owner, expiresAt: new Date(now + 300_000).toISOString()
  }).onConflictDoUpdate({
    target: [bucketPolicyLocks.accountId, bucketPolicyLocks.jurisdiction, bucketPolicyLocks.bucket, bucketPolicyLocks.policy],
    set: { owner, expiresAt: new Date(now + 300_000).toISOString() },
    setWhere: lte(bucketPolicyLocks.expiresAt, nowIso)
  }).returning({ owner: bucketPolicyLocks.owner });
  if (!lock.length) throw error(409, 'Aturan bucket sedang diperbarui. Muat ulang dan coba lagi.');
  const release = db.delete(bucketPolicyLocks).where(and(
    eq(bucketPolicyLocks.accountId, physicalBucket[0]), eq(bucketPolicyLocks.jurisdiction, physicalBucket[1]),
    eq(bucketPolicyLocks.bucket, physicalBucket[2]), eq(bucketPolicyLocks.policy, policy), eq(bucketPolicyLocks.owner, owner)
  ));

  try {
    const existing = await cloudflare(connection, policy, token);
    if (input.revision !== await revision(existing)) throw error(409, 'Aturan telah berubah di Cloudflare. Muat ulang sebelum menyimpan.');
    const rule: Rule = policy === 'lifecycle'
      ? { id: managedId, enabled, conditions: { prefix }, deleteObjectsTransition: { condition: { maxAge: days * secondsPerDay, type: 'Age' } } }
      : { id: managedId, enabled, prefix, condition: { maxAgeSeconds: days * secondsPerDay, type: 'Age' } };
    const rules = [...existing.filter(value => value.id !== managedId), rule];
    await cloudflare(connection, policy, token, rules);
    await db.batch([
      audit(db, { administrativeAudit }, admin.id, 'connection.policy_updated', connection.id, { policy, enabled, prefix, days }),
      release
    ]);
    return responseFor(await cloudflare(connection, policy, token), policy);
  } finally {
    await release;
  }
};
