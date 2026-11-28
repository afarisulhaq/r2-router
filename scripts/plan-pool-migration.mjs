import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function inventory(bucket) {
  if (typeof bucket?.id !== 'string' || !bucket.id || !Array.isArray(bucket.objects)) {
    throw new Error('Setiap bucket harus berisi ID dan daftar objek.');
  }
  const objects = new Map();
  let bytes = 0;
  for (const entry of bucket.objects) {
    const { key, size, sha256 } = entry ?? {};
    if (typeof key !== 'string' || !key || Buffer.byteLength(key) > 1024 ||
      key.split('/').some(segment => segment === '.' || segment === '..') ||
      !Number.isSafeInteger(size) || size < 0 ||
      typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(sha256) || objects.has(key)) {
      throw new Error(`Inventaris objek tidak valid pada bucket ${bucket.id}.`);
    }
    objects.set(key, { key, size, sha256: sha256.toLowerCase() });
    bytes += size;
    if (!Number.isSafeInteger(bytes)) throw new Error(`Ukuran inventaris melebihi rentang aman pada bucket ${bucket.id}.`);
  }
  return { id: bucket.id, objects, bytes };
}

export function targetsFrom(rows) {
  return rows.map(row => {
    const target = inventory(row);
    const { available, maxBytes = 0, maxObjects = 0 } = row;
    if (typeof available !== 'boolean' || ![maxBytes, maxObjects].every(value => Number.isSafeInteger(value) && value >= 0)) {
      throw new Error(`Status atau batas target ${target.id} tidak valid.`);
    }
    return { ...target, available, maxBytes, maxObjects };
  }).sort((a, b) => a.id.localeCompare(b.id, 'en'));
}

export function sameContent(first, second) {
  return first.size === second.size && first.sha256 === second.sha256;
}

export function validOperation(operation) {
  return operation && ['copy', 'verify_existing'].includes(operation.action) &&
    [operation.source, operation.destination].every(value => typeof value === 'string' && value.length > 0) &&
    typeof operation.key === 'string' && operation.key.length > 0 && Buffer.byteLength(operation.key) <= 1024 &&
    !operation.key.split('/').some(segment => segment === '.' || segment === '..') &&
    Number.isSafeInteger(operation.size) && operation.size >= 0 &&
    typeof operation.sha256 === 'string' && /^[a-f0-9]{64}$/.test(operation.sha256);
}

export function planPoolMigration(input) {
  if (!Array.isArray(input?.sources) || !input.sources.length || !Array.isArray(input.targets) || !input.targets.length) {
    throw new Error('Sediakan inventaris sumber dan target.');
  }
  const sources = input.sources.map(inventory).sort((a, b) => a.id.localeCompare(b.id, 'en'));
  const targets = targetsFrom(input.targets);
  if (new Set(sources.map(({ id }) => id)).size !== sources.length ||
    new Set(targets.map(({ id }) => id)).size !== targets.length) throw new Error('ID bucket harus unik dalam setiap daftar.');
  const candidates = new Map();
  for (const source of sources) {
    for (const entry of source.objects.values()) {
      const previous = candidates.get(entry.key) ?? [];
      previous.push({ ...entry, source: source.id });
      candidates.set(entry.key, previous);
    }
  }

  const operations = [];
  const blocked = [];
  const bySize = [...candidates].sort(([aKey, a], [bKey, b]) => b[0].size - a[0].size || aKey.localeCompare(bKey, 'en'));
  for (const [key, copies] of bySize) {
    const [entry] = copies;
    if (copies.some(copy => !sameContent(entry, copy))) {
      blocked.push({ key, reason: 'source_conflict' });
      continue;
    }
    const occupied = targets.filter(target => target.objects.has(key));
    if (occupied.some(target => !sameContent(entry, target.objects.get(key)))) {
      blocked.push({ key, reason: 'destination_conflict' });
      continue;
    }
    const present = occupied.find(target => target.available);
    if (present) {
      operations.push({ ...entry, destination: present.id, action: 'verify_existing' });
      continue;
    }
    const destination = targets.find(target => target.available &&
      Number.isSafeInteger(target.bytes + entry.size) &&
      (!target.maxBytes || target.bytes + entry.size <= target.maxBytes) &&
      (!target.maxObjects || target.objects.size + 1 <= target.maxObjects));
    if (!destination) {
      blocked.push({ key, reason: 'no_target_capacity' });
      continue;
    }
    destination.objects.set(key, entry);
    destination.bytes += entry.size;
    operations.push({ ...entry, destination: destination.id, action: 'copy' });
  }

  return {
    operations,
    blocked,
    capacity: targets.map(({ id, bytes, objects }) => ({ id, projectedBytes: bytes, projectedObjects: objects.size }))
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Penggunaan: node scripts/plan-pool-migration.mjs inventaris.json');
    const input = JSON.parse(await readFile(process.argv[2], 'utf8'));
    const plan = planPoolMigration(input);
    process.stdout.write(JSON.stringify(plan, null, 2) + '\n');
    if (plan.blocked.length) process.exitCode = 2;
  } catch (cause) {
    process.stderr.write(String(cause instanceof Error ? cause.message : cause) + '\n');
    process.exitCode = 1;
  }
}
