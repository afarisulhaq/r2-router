import { validOperation, type Operation } from './plan-pool-migration.ts';
import { createHash } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import { link, lstat, mkdtemp, open, readFile, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

export function localObjectFilename(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

async function fingerprint(file: string, copyTo: string | undefined, expectedSize: number): Promise<string | null> {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size !== expectedSize) return null;
    let size = 0;
    const hash = createHash('sha256');
    const stream = handle.createReadStream({ autoClose: false });
    if (copyTo) {
      const measure = new Transform({
        transform(chunk, _encoding, callback) {
          size += chunk.length;
          if (size > expectedSize) return callback(new Error('Ukuran sumber berubah saat disalin.'));
          hash.update(chunk);
          callback(null, chunk);
        }
      });
      await pipeline(stream, measure, createWriteStream(copyTo, { flags: 'wx', mode: 0o600 }));
    } else {
      for await (const chunk of stream) {
        size += chunk.length;
        if (size > expectedSize) return null;
        hash.update(chunk);
      }
    }
    return size === expectedSize ? hash.digest('hex') : null;
  } finally {
    await handle.close();
  }
}

export async function applyLocalPoolPlan(root: string, plan: { operations: Operation[]; blocked: unknown[] }) {
  if (!Array.isArray(plan?.operations) || !Array.isArray(plan.blocked) || plan.operations.some(operation => !validOperation(operation))) {
    throw new Error('Format rencana migrasi tidak valid.');
  }
  if (plan.blocked.length) throw new Error('Selesaikan objek yang tertahan sebelum menjalankan rencana.');
  const base = await realpath(root);
  const buckets = new Map<string, string>();
  for (const { source, destination } of plan.operations) {
    for (const id of [source, destination]) {
      if (!/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(id)) throw new Error('ID bucket tidak valid untuk direktori fixture.');
      if (buckets.has(id)) continue;
      const directory = join(base, id);
      if (!(await lstat(directory)).isDirectory()) throw new Error('Folder fixture bucket harus berupa direktori lokal biasa.');
      buckets.set(id, directory);
    }
  }

  const results: { key: string; destination: string; status: 'verified_existing' | 'copied_and_verified' }[] = [];
  for (const { source, destination, action, key, size, sha256 } of plan.operations) {
    const filename = localObjectFilename(key);
    const destinationDirectory = buckets.get(destination);
    const sourceDirectory = buckets.get(source);
    if (!destinationDirectory || !sourceDirectory) throw new Error('Direktori bucket tidak ditemukan dalam rencana.');
    const target = join(destinationDirectory, filename);
    const existing = await fingerprint(target, undefined, size).catch(cause => {
      if (cause.code !== 'ENOENT') throw cause;
      return undefined;
    });
    if (existing === sha256) {
      results.push({ key, destination, status: 'verified_existing' });
      continue;
    }
    if (existing !== undefined || action === 'verify_existing') throw new Error(`Tujuan tidak cocok dengan rencana: ${destination}/${key}`);

    const staging = await mkdtemp(join(destinationDirectory, '.pool-copy-'));
    const staged = join(staging, 'object');
    try {
      const measured = await fingerprint(join(sourceDirectory, filename), staged, size);
      if (measured !== sha256) throw new Error(`Sumber tidak cocok dengan rencana: ${source}/${key}`);
      await link(staged, target).catch(async cause => {
        if (cause.code !== 'EEXIST' || await fingerprint(target, undefined, size) !== sha256) throw cause;
      });
      results.push({ key, destination, status: 'copied_and_verified' });
    } finally {
      await rm(staging, { recursive: true });
    }
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 4) throw new Error('Penggunaan: bun scripts/apply-local-pool-plan.ts rencana.json direktori-fixture');
    const plan = JSON.parse(await readFile(process.argv[2], 'utf8'));
    const results = await applyLocalPoolPlan(process.argv[3], plan);
    process.stdout.write(JSON.stringify(results, null, 2) + '\n');
  } catch (cause) {
    process.stderr.write(String(cause instanceof Error ? cause.message : cause) + '\n');
    process.exitCode = 1;
  }
}
