import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { RequestEvent } from '@sveltejs/kit';
import { env, type Principal } from './security';
import { userConnectionAccess } from './teams';
import { activeTeamIdFor } from './active-team';

// Kuota gratis Cloudflare R2 per akun. Dipakai sebagai kapasitas node.
export const FREE_TIER_BYTES = 10 * 1024 ** 3;

export interface PoolNode {
  accountId: string;
  name: string;
  buckets: number;
  usedBytes: number;
  capBytes: number;
  objects: number;
  // false bila belum ada pemindaian metrik: angka terpakai belum bisa dipercaya.
  scanned: boolean;
}

export interface PoolSummary {
  endpoint: string;
  nodes: PoolNode[];
  connectionIds: string[];
  bucketCount: number;
  usedBytes: number;
  capBytes: number;
  objects: number;
}

export interface ActivityLine {
  id: string;
  action: string;
  objectKey: string | null;
  node: string;
  createdAt: string;
}

interface ConnectionRow {
  id: string;
  name: string;
  accountId: string;
  storageBytes: number | null;
  objectCount: number | null;
  updatedAt: string | null;
}

// Hanya bucket di team yang sedang aktif dan bisa dibuka pengguna (sama seperti authorizeConnection);
// role akun admin tidak menambah bucket yang terlihat.
async function visibleConnections(event: RequestEvent, user: Principal) {
  const settings = env(event);
  const { drizzle: db, schema } = settings;
  const teamId = await activeTeamIdFor(event, settings, user);
  if (!teamId) return [];
  const rows = (await db
    .select({
      id: schema.connections.id,
      name: schema.connections.name,
      accountId: schema.connections.accountId,
      storageBytes: schema.bucketMetrics.storageBytes,
      objectCount: schema.bucketMetrics.objectCount,
      updatedAt: schema.bucketMetrics.updatedAt
    })
    .from(schema.connections)
    .leftJoin(schema.bucketMetrics, eq(schema.bucketMetrics.connectionId, schema.connections.id))
    .orderBy(asc(schema.connections.name), asc(schema.connections.id))) as ConnectionRow[];

  const allowed = await userConnectionAccess(settings, user.id, teamId);
  return rows.filter((row) => allowed.has(row.id));
}

export async function loadPoolSummary(event: RequestEvent, user: Principal): Promise<PoolSummary> {
  const rows = await visibleConnections(event, user);
  const byAccount = new Map<string, PoolNode>();

  for (const row of rows) {
    // Kuota gratis berlaku per akun, jadi beberapa bucket satu akun digabung jadi satu node.
    const key = row.accountId.toLowerCase();
    const node = byAccount.get(key) ?? {
      accountId: row.accountId,
      name: row.name,
      buckets: 0,
      usedBytes: 0,
      capBytes: FREE_TIER_BYTES,
      objects: 0,
      scanned: true
    };
    node.buckets += 1;
    node.usedBytes += row.storageBytes ?? 0;
    node.objects += row.objectCount ?? 0;
    if (!row.updatedAt) node.scanned = false;
    byAccount.set(key, node);
  }

  const nodes = [...byAccount.values()];
  return {
    // Gateway S3 dilayani route /s3 di origin yang sama.
    endpoint: `${event.url.origin}/s3`,
    nodes,
    connectionIds: rows.map((row) => row.id),
    bucketCount: rows.length,
    usedBytes: nodes.reduce((sum, node) => sum + node.usedBytes, 0),
    capBytes: nodes.reduce((sum, node) => sum + node.capBytes, 0),
    objects: nodes.reduce((sum, node) => sum + node.objects, 0)
  };
}

export async function loadRecentActivity(
  event: RequestEvent,
  user: Principal,
  limit = 12
): Promise<ActivityLine[]> {
  const { drizzle: db, schema } = env(event);
  const visible = new Map((await visibleConnections(event, user)).map((row) => [row.id, row.name]));
  if (visible.size === 0) return [];

  const rows = (await db
    .select({
      id: schema.activity.id,
      connectionId: schema.activity.connectionId,
      action: schema.activity.action,
      objectKey: schema.activity.objectKey,
      createdAt: schema.activity.createdAt
    })
    .from(schema.activity)
    // Disaring di SQL: aktivitas bucket tim lain yang lebih baru tidak boleh menggeser aktivitas bucket yang terlihat.
    .where(inArray(schema.activity.connectionId, [...visible.keys()]))
    .orderBy(desc(schema.activity.createdAt))
    .limit(limit)) as {
    id: string;
    connectionId: string;
    action: string;
    objectKey: string | null;
    createdAt: string;
  }[];

  return rows
    .map((row) => ({
      id: row.id,
      action: row.action,
      objectKey: row.objectKey,
      node: visible.get(row.connectionId) ?? '—',
      createdAt: row.createdAt
    }));
}
