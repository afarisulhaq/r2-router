import assert from 'node:assert/strict';
import { planPoolMigration } from '../scripts/plan-pool-migration.ts';

const object = (key: string, size: number, hash = 'a') => ({ key, size, sha256: hash.repeat(64) });
const source = (id: string, objects: ReturnType<typeof object>[]) => ({ id, objects });
const target = (id: string, objects: ReturnType<typeof object>[], limits: { maxBytes?: number; maxObjects?: number; available?: boolean } = {}) => ({ id, available: true, objects, ...limits });
const input = {
  sources: [
    source('origin-a', [object('file', 5), object('verify', 3), object('same', 4), object('conflict', 2), object('full', 1)]),
    source('origin-b', [object('same', 4, 'b')])
  ],
  targets: [
    target('primary', [object('verify', 3), object('conflict', 2, 'c')], { maxBytes: 10, maxObjects: 3 }),
    target('unavailable', [], { available: false }),
    target('secondary', [], { maxBytes: 1 })
  ]
};
const plan = planPoolMigration(input);
assert.deepEqual(plan.operations.map(({ key, destination, action }) => [key, destination, action]), [
  ['file', 'primary', 'copy'],
  ['verify', 'primary', 'verify_existing'],
  ['full', 'secondary', 'copy']
]);
assert.deepEqual(plan.blocked.map(({ key, reason }) => [key, reason]), [
  ['same', 'source_conflict'],
  ['conflict', 'destination_conflict']
]);
assert.deepEqual(planPoolMigration({ ...input, targets: [...input.targets].reverse() }), plan);
const blocked = planPoolMigration({
  sources: [source('source', [object('large', 9)])],
  targets: [target('full', [], { maxBytes: 8 }), target('offline', [], { available: false })]
});
assert.deepEqual(blocked.blocked, [{ key: 'large', reason: 'no_target_capacity' }]);
assert.throws(() => planPoolMigration({ sources: [source('s', [object('../escape', 3)])], targets: [target('t', [])] }), /tidak valid/);
console.log('Passed: offline pool plan, stable placement, quota, duplicate verification, and conflict isolation.');

const { applyLocalPoolPlan, localObjectFilename } = await import('../scripts/apply-local-pool-plan.ts');
const { createHash } = await import('node:crypto');
const { mkdir, mkdtemp, readFile, rm, symlink, writeFile } = await import('node:fs/promises');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const root = await mkdtemp(join(tmpdir(), 'r2-pool-fixture-'));
try {
  const origin = join(root, 'source');
  const destination = join(root, 'target');
  await Promise.all([mkdir(origin), mkdir(destination)]);
  const data = Buffer.from('hello');
  const key = 'folder/file.txt';
  const filename = localObjectFilename(key);
  const entry = { key, size: data.length, sha256: createHash('sha256').update(data).digest('hex') };
  const input = { sources: [source('source', [entry])], targets: [target('target', [])] };
  const plan = planPoolMigration(input);
  await writeFile(join(origin, filename), 'wrong');
  await assert.rejects(async () => await applyLocalPoolPlan(root, plan), /Sumber tidak cocok/);
  await assert.rejects(async () => await readFile(join(destination, filename)), { code: 'ENOENT' });
  await writeFile(join(origin, filename), data);
  assert.equal((await applyLocalPoolPlan(root, plan))[0].status, 'copied_and_verified');
  assert.equal((await applyLocalPoolPlan(root, plan))[0].status, 'verified_existing');
  assert.deepEqual(await readFile(join(origin, filename)), data);
  await writeFile(join(destination, filename), 'other');
  await assert.rejects(async () => await applyLocalPoolPlan(root, plan), /Tujuan tidak cocok/);
  assert.equal(await readFile(join(destination, filename), 'utf8'), 'other');
  await symlink(origin, join(root, 'redirected'));
  await assert.rejects(async () => await applyLocalPoolPlan(root, planPoolMigration({ ...input, targets: [target('redirected', [])] })), /direktori lokal biasa/);
  console.log('Passed: local pool copy, checksum, safe retry, rejected conflicts, and preserved source.');
} finally {
  await rm(root, { recursive: true, force: true });
}

const { reconcilePoolPlan } = await import('../scripts/reconcile-pool-plan.ts');
const record = object('report.csv', 5);
const proposed = planPoolMigration({ sources: [source('src', [record])], targets: [target('dst', [])] });
const current = { sources: [source('src', [record])], targets: [target('dst', [record])] };
assert.deepEqual(reconcilePoolPlan(proposed, current), {
  ready: true, issues: [], locations: [{ key: record.key, bucket: 'dst', size: record.size, sha256: record.sha256 }]
});
const drift = reconcilePoolPlan(proposed, {
  sources: [source('src', [record]), source('another', [object('new-file', 2)])],
  targets: [target('dst', [object('report.csv', 5, 'b')], { maxBytes: 2, available: false })]
});
assert.deepEqual(drift.locations, []);
assert.deepEqual(drift.issues.map(issue => issue.reason),
  ['source_drift', 'target_over_capacity', 'destination_conflict', 'destination_unavailable']);
assert.deepEqual(reconcilePoolPlan(proposed, { sources: [], targets: [target('dst', [])] }).issues.map(issue => issue.reason),
  ['source_missing', 'destination_missing']);
console.log('Passed: pool reconciliation publishes locations only when fresh inventories match.');
