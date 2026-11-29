import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { inventory, sameContent, targetsFrom, validOperation, type InventoryInput, type Operation, type Target } from './plan-pool-migration.ts';

function byId<T extends { id: string }>(buckets: T[]): Map<string, T> {
  const result = new Map(buckets.map(bucket => [bucket.id, bucket]));
  if (result.size !== buckets.length) throw new Error('ID bucket harus unik dalam setiap daftar.');
  return result;
}

export function reconcilePoolPlan(plan: { operations: Operation[]; blocked: { key: string; reason: string }[] }, fresh: { sources: InventoryInput[]; targets: InventoryInput[] }) {
  if (!Array.isArray(plan?.operations) || !Array.isArray(plan.blocked) || plan.operations.some(operation => !validOperation(operation)) ||
    !Array.isArray(fresh?.sources) || !Array.isArray(fresh.targets)) throw new Error('Format rencana atau inventaris tidak valid.');
  const operations = new Map<string, Operation>(plan.operations.map(operation => [operation.key, operation]));
  if (operations.size !== plan.operations.length) throw new Error('Key dalam rencana harus unik.');
  const sources = byId(fresh.sources.map(inventory));
  const targets = byId<Target>(targetsFrom(fresh.targets));
  const issues: { key?: string; bucket?: string; reason: string }[] = [...plan.blocked];
  const locations: { key: string; bucket: string; size: number; sha256: string }[] = [];

  for (const bucket of sources.values()) {
    for (const entry of bucket.objects.values()) {
      const planned = operations.get(entry.key);
      if (!planned || !sameContent(entry, planned)) {
        issues.push({ key: entry.key, bucket: bucket.id, reason: 'source_drift' });
      }
    }
  }
  for (const bucket of targets.values()) {
    if ((bucket.maxBytes && bucket.bytes > bucket.maxBytes) || (bucket.maxObjects && bucket.objects.size > bucket.maxObjects)) {
      issues.push({ bucket: bucket.id, reason: 'target_over_capacity' });
    }
    for (const entry of bucket.objects.values()) {
      const planned = operations.get(entry.key);
      if (planned && !sameContent(entry, planned)) {
        issues.push({ key: entry.key, bucket: bucket.id, reason: 'destination_conflict' });
      }
    }
  }
  for (const operation of operations.values()) {
    const { key, source, destination, size, sha256 } = operation;
    if (!sources.get(source)?.objects.has(key)) issues.push({ key, bucket: source, reason: 'source_missing' });
    const target = targets.get(destination);
    if (!target?.available) {
      issues.push({ key, bucket: destination, reason: 'destination_unavailable' });
    } else if (!target.objects.has(key)) {
      issues.push({ key, bucket: destination, reason: 'destination_missing' });
    }
    locations.push({ key, bucket: destination, size, sha256 });
  }
  return issues.length ? { ready: false, issues, locations: [] } : { ready: true, issues: [], locations };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 4) throw new Error('Penggunaan: bun scripts/reconcile-pool-plan.ts rencana.json inventaris-terbaru.json');
    const [plan, fresh] = await Promise.all(process.argv.slice(2).map(async path => JSON.parse(await readFile(path, 'utf8'))));
    const result = reconcilePoolPlan(plan, fresh);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (!result.ready) process.exitCode = 2;
  } catch (cause) {
    process.stderr.write(String(cause instanceof Error ? cause.message : cause) + '\n');
    process.exitCode = 1;
  }
}
