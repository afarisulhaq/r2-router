import { asc, eq } from 'drizzle-orm';
import { requireActiveTeamOwner } from '$lib/server/active-team';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async event => {
  const { settings, teamId } = await requireActiveTeamOwner(event);
  const { connections, bucketMetrics } = settings.schema;
  const rows = await settings.drizzle.select({
    id: connections.id,
    name: connections.name,
    accountId: connections.accountId,
    bucket: connections.bucket,
    jurisdiction: connections.jurisdiction,
    maxFileBytes: connections.maxFileBytes,
    capacityWarningBytes: connections.capacityWarningBytes,
    usedBytes: bucketMetrics.storageBytes,
    objects: bucketMetrics.objectCount,
    scanned: bucketMetrics.updatedAt
  }).from(connections)
    .leftJoin(bucketMetrics, eq(bucketMetrics.connectionId, connections.id))
    .where(eq(connections.teamId, teamId))
    .orderBy(asc(connections.accountId), asc(connections.name), asc(connections.bucket)) as {
      id: string; name: string; accountId: string; bucket: string; jurisdiction: string;
      maxFileBytes: number; capacityWarningBytes: number; usedBytes: number | null; objects: number | null; scanned: string | null;
    }[];
  return { connections: rows.map(row => ({ ...row, usedBytes: row.usedBytes ?? 0, objects: row.objects ?? 0, scanned: Boolean(row.scanned) })) };
};
