import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { testDatabase } from './db';
import { ensureTestAdmin, ownBuckets, ensurePersonalTeam, loadModule, requestEvent } from './helpers';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const database = testDatabase();
const { drizzle: db, schema, dialect } = database;
const pg = dialect === 'postgres';
const secret = 'pool-summary-session-secret-long-enough';
try {
  const summary = await loadModule<typeof import('../src/lib/server/pool-summary.ts')>(vite, '/src/lib/server/pool-summary.ts');
  const now = new Date().toISOString(), flag = (value: boolean) => (pg ? Number(value) : value) as unknown as boolean;
  const addUser = (id: string, role: 'admin' | 'member') => db.insert(schema.users).values({
    id, name: id, email: id + '@example.test', passwordHash: 'h', passwordSalt: 's', role, disabled: flag(false), sessionVersion: 1,
    mustChangePassword: flag(false), createdAt: now
  });
  const addBucket = (id: string, accountId: string, teamId: string, bytes: number, objects: number) => db.insert(schema.connections).values({
    id, name: id, accountId, bucket: id, jurisdiction: '', accessKeyCipher: 'x', secretKeyCipher: 'x', createdAt: now, teamId
  }).then(() => db.insert(schema.bucketMetrics).values({ connectionId: id, storageBytes: bytes, objectCount: objects, updatedAt: now }));
  const principal = (id: string, role: 'admin' | 'member') => ({ id, name: id, email: id + '@example.test', role, admin: role === 'admin', mustChangePassword: false });
  const event = (team?: string) => requestEvent({
    url: new URL('https://app.example.test/overview'), params: {}, platform: { env: { DB: {}, SESSION_SECRET: secret, ENCRYPTION_KEY: secret, drizzle: db, schema, dialect } },
    cookies: { get: (name: string) => name === 'r2_team' ? team : undefined }
  }) as never;

  // Tim admin test memiliki A, B (satu akun) dan C; tim bersama "shared" (owner owner2) memiliki D.
  const adminTeam = await ensurePersonalTeam(db, schema, pg, await ensureTestAdmin(database));
  await addUser('owner2', 'member'); await addUser('m1', 'member'); await addUser('outsider', 'admin');
  await db.insert(schema.teams).values({ id: 'shared', name: 'Shared', personal: pg ? 0 : false, createdAt: now });
  await db.insert(schema.teamMembers).values({ teamId: 'shared', userId: 'owner2', role: 'owner', createdAt: now });
  await addBucket('A', 'account-1', adminTeam, 100, 1);
  await addBucket('B', 'account-1', adminTeam, 200, 2);
  await addBucket('C', 'account-2', adminTeam, 400, 4);
  await addBucket('D', 'account-3', 'shared', 800, 8);
  // m1: member tim admin dengan izin hanya pada A, dan member tim shared dengan izin pada D.
  await db.insert(schema.teamMembers).values([{ teamId: adminTeam, userId: 'm1', role: 'member', createdAt: now }, { teamId: 'shared', userId: 'm1', role: 'member', createdAt: now }]);
  await db.insert(schema.teamMemberAccess).values([{ teamId: adminTeam, userId: 'm1', connectionId: 'A', permission: 'read' }, { teamId: 'shared', userId: 'm1', connectionId: 'D', permission: 'read' }]);

  // Owner melihat semua bucket tim aktif; bucket satu akun digabung jadi satu node, tim lain tidak ikut.
  const owner = await summary.loadPoolSummary(event(adminTeam), principal('admin', 'admin'));
  assert.deepEqual(owner.connectionIds, ['A', 'B', 'C']);
  assert.equal(owner.bucketCount, 3);
  assert.equal(owner.usedBytes, 700);
  assert.equal(owner.objects, 7);
  assert.deepEqual(owner.nodes.map(node => [node.accountId, node.buckets]), [['account-1', 2], ['account-2', 1]]);
  assert.equal(owner.capBytes, 2 * summary.FREE_TIER_BYTES);

  // Role admin yang bukan anggota tim tidak melihat bucket apa pun, dan cookie tim lain tidak membocorkannya.
  const outsider = await summary.loadPoolSummary(event(adminTeam), principal('outsider', 'admin'));
  assert.deepEqual([outsider.bucketCount, outsider.usedBytes, outsider.connectionIds], [0, 0, []]);
  const forged = await summary.loadPoolSummary(event('shared'), principal('admin', 'admin'));
  assert.deepEqual(forged.connectionIds, ['A', 'B', 'C']);

  // Member hanya melihat bucket yang diberi izin, di tim yang sedang aktif.
  assert.deepEqual((await summary.loadPoolSummary(event(adminTeam), principal('m1', 'member'))).connectionIds, ['A']);
  const shared = await summary.loadPoolSummary(event('shared'), principal('m1', 'member'));
  assert.deepEqual([shared.connectionIds, shared.usedBytes], [['D'], 800]);

  // Aktivitas bucket tim lain yang lebih baru tidak boleh menggeser aktivitas yang terlihat (limit sebelumnya diambil sebelum disaring).
  await db.insert(schema.activity).values({ id: 'act-visible', connectionId: 'A', action: 'object.uploaded', objectKey: 'file.txt', createdAt: '2026-01-01T00:00:00.000Z', actorId: 'admin' });
  for (let index = 0; index < 60; index++) {
    await db.insert(schema.activity).values({ id: 'act-other-' + index, connectionId: 'D', action: 'object.deleted', objectKey: 'x' + index, createdAt: '2026-02-01T00:00:' + String(index).padStart(2, '0') + '.000Z', actorId: 'owner2' });
  }
  const recent = await summary.loadRecentActivity(event(adminTeam), principal('m1', 'member'));
  assert.deepEqual(recent.map(line => [line.id, line.node]), [['act-visible', 'A']]);
  assert.equal((await summary.loadRecentActivity(event(adminTeam), principal('outsider', 'admin'))).length, 0);
  assert.equal((await summary.loadRecentActivity(event('shared'), principal('m1', 'member'))).length, 12);

  console.log('Passed: pool summary counts only the active team\'s accessible buckets, ignores admin role and foreign team cookies, and keeps recent activity scoped (' + (pg ? 'PostgreSQL' : 'SQLite') + ').');
} finally {
  database.close();
  await vite.close();
}
