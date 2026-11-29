import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Database } from 'bun:sqlite';
import { PGlite } from '@electric-sql/pglite';

// Migrasi 0005 (Drizzle) / 0018 (D1) / 0008 (Neon): bucket dimiliki tim, izin per member menggantikan team_bucket_access.
// Bucket lama pindah ke tim pribadi admin tertua; akses lama dan akses admin lain tetap berlaku sebagai izin per member.
const files = (dir: string, until?: string) => fs.readdirSync(dir).filter(name => name.endsWith('.sql')).sort().filter(name => !until || name < until);
const read = (dir: string, name: string) => fs.readFileSync(`${dir}/${name}`, 'utf8').replaceAll('--> statement-breakpoint', '');

type Chain = { label: string; dir: string; before: string; kind: 'sqlite' | 'postgres' };
const chains: Chain[] = [
  { label: 'drizzle sqlite', dir: 'drizzle/migrations/sqlite', before: '0005', kind: 'sqlite' },
  { label: 'd1 legacy', dir: 'migrations', before: '0018', kind: 'sqlite' },
  { label: 'drizzle postgres', dir: 'drizzle/migrations/postgres', before: '0005', kind: 'postgres' },
  { label: 'neon legacy', dir: 'migrations/neon', before: '0008', kind: 'postgres' }
];

const user = (id: string, name: string, role: string, createdAt: string) =>
  `INSERT INTO users (id, name, email, password_hash, password_salt, role, created_at) VALUES ('${id}', '${name}', '${id}@example.test', 'h', 's', '${role}', '${createdAt}')`;
const personalTeam = (id: string, name: string) =>
  [`INSERT INTO teams (id, name, personal, created_at) VALUES ('team-${id}', '${name.replaceAll("'", "''")}', 1, 'now')`,
   `INSERT INTO team_members (team_id, user_id, role, created_at) VALUES ('team-${id}', '${id}', 'owner', 'now')`];
const bucket = (id: string) =>
  `INSERT INTO connections (id, name, account_id, bucket, access_key_cipher, secret_key_cipher, created_at) VALUES ('${id}', '${id}', 'acct', '${id}', 'x', 'x', 'now')`;

// u1 = admin tertua, u3 = admin lain, u2 dan u4 = member. Tim bersama "shared": u2 owner, u4 member.
const common = [
  bucket('c1'), bucket('c2'),
  user('u1', 'Ann', 'admin', '2026-01-01T00:00:00.000Z'),
  user('u2', 'Bo', 'member', '2026-01-02T00:00:00.000Z'),
  user('u3', 'Cy', 'admin', '2026-01-03T00:00:00.000Z'),
  user('u4', 'Di', 'member', '2026-01-04T00:00:00.000Z'),
  ...personalTeam('u1', "Ann's team"), ...personalTeam('u2', "Bo's team"), ...personalTeam('u3', "Cy's team"), ...personalTeam('u4', "Di's team"),
  "INSERT INTO teams (id, name, personal, created_at) VALUES ('shared', 'Shared', 0, 'now')",
  "INSERT INTO team_members (team_id, user_id, role, created_at) VALUES ('shared', 'u2', 'owner', '2026-02-01')",
  "INSERT INTO team_members (team_id, user_id, role, created_at) VALUES ('shared', 'u4', 'member', '2026-02-02')",
  "INSERT INTO team_bucket_access (team_id, connection_id, permission) VALUES ('shared', 'c1', 'write')",
  "INSERT INTO team_bucket_access (team_id, connection_id, permission) VALUES ('shared', 'c2', 'read')",
  "INSERT INTO team_bucket_access (team_id, connection_id, permission) VALUES ('team-u2', 'c1', 'read')"
];
// Tanpa admin sama sekali: bucket tidak punya pemilik dan tidak ada akses yang dibuat.
const noAdmin = [
  bucket('c1'),
  user('u2', 'Bo', 'member', '2026-01-02T00:00:00.000Z'),
  ...personalTeam('u2', "Bo's team"),
  "INSERT INTO team_bucket_access (team_id, connection_id, permission) VALUES ('team-u2', 'c1', 'read')"
];

const checks = {
  buckets: 'SELECT id, team_id FROM connections ORDER BY id',
  members: 'SELECT team_id, user_id, role FROM team_members WHERE team_id = \'team-u1\' ORDER BY user_id',
  access: 'SELECT team_id, user_id, connection_id, permission FROM team_member_access ORDER BY user_id, connection_id'
};
const expectedFull = {
  // Semua bucket pindah ke tim pribadi admin tertua.
  buckets: [{ id: 'c1', team_id: 'team-u1' }, { id: 'c2', team_id: 'team-u1' }],
  // Owner tetap owner; orang yang dulu punya akses (u2, u4) dan admin lain (u3) menjadi member.
  members: [
    { team_id: 'team-u1', user_id: 'u1', role: 'owner' }, { team_id: 'team-u1', user_id: 'u2', role: 'member' },
    { team_id: 'team-u1', user_id: 'u3', role: 'member' }, { team_id: 'team-u1', user_id: 'u4', role: 'member' }
  ],
  // Izin tertinggi menang (u2 c1: write dari tim bersama mengalahkan read dari tim pribadi); admin lain dapat write di semua bucket;
  // owner (u1) tidak butuh baris izin.
  access: [
    { team_id: 'team-u1', user_id: 'u2', connection_id: 'c1', permission: 'write' },
    { team_id: 'team-u1', user_id: 'u2', connection_id: 'c2', permission: 'read' },
    { team_id: 'team-u1', user_id: 'u3', connection_id: 'c1', permission: 'write' },
    { team_id: 'team-u1', user_id: 'u3', connection_id: 'c2', permission: 'write' },
    { team_id: 'team-u1', user_id: 'u4', connection_id: 'c1', permission: 'write' },
    { team_id: 'team-u1', user_id: 'u4', connection_id: 'c2', permission: 'read' }
  ]
};
const expectedNoAdmin = {
  buckets: [{ id: 'c1', team_id: null }],
  members: [],
  access: []
};

for (const chain of chains) {
  const next = files(chain.dir).find(name => name.startsWith(chain.before));
  assert.ok(next, `${chain.label}: migrasi ${chain.before} tidak ditemukan`);
  const previous = files(chain.dir, chain.before);

  for (const [scenario, seed, expected] of [['admin', common, expectedFull], ['tanpa admin', noAdmin, expectedNoAdmin]] as const) {
    const label = `${chain.label} (${scenario})`;
    if (chain.kind === 'sqlite') {
      const db = new Database(':memory:');
      db.exec('PRAGMA foreign_keys = ON');
      for (const name of previous) db.exec(read(chain.dir, name));
      for (const statement of seed) db.exec(statement);
      db.exec(read(chain.dir, next));
      for (const [key, query] of Object.entries(checks)) {
        assert.deepEqual(db.query(query).all(), expected[key as keyof typeof expected], `${label}: ${key}`);
      }
      assert.equal((db.query("SELECT COUNT(*) AS total FROM sqlite_master WHERE name = 'team_bucket_access'").get() as { total: number }).total, 0, `${label}: team_bucket_access harus hilang`);
      assert.deepEqual(db.query('PRAGMA foreign_key_check').all(), [], `${label}: foreign key`);
      if (scenario === 'admin') {
        // Menghapus bucket membersihkan izinnya; menghapus pengguna membersihkan keanggotaan dan izinnya.
        db.exec("DELETE FROM connections WHERE id = 'c2'");
        assert.equal((db.query('SELECT COUNT(*) AS total FROM team_member_access').get() as { total: number }).total, 3, `${label}: cascade bucket`);
        db.exec("DELETE FROM users WHERE id = 'u4'");
        assert.equal((db.query("SELECT COUNT(*) AS total FROM team_member_access WHERE user_id = 'u4'").get() as { total: number }).total, 0, `${label}: cascade pengguna`);
        // Tim yang masih memiliki bucket tidak boleh terhapus begitu saja.
        assert.throws(() => db.exec("DELETE FROM teams WHERE id = 'team-u1'"), `${label}: tim pemilik bucket tidak boleh terhapus`);
      }
      db.close();
    } else {
      const pg = new PGlite({ parsers: { 20: Number } });
      for (const name of previous) await pg.exec(read(chain.dir, name));
      for (const statement of seed) await pg.exec(statement);
      await pg.exec(read(chain.dir, next));
      for (const [key, query] of Object.entries(checks)) {
        const { rows } = await pg.query<Record<string, unknown>>(query);
        assert.deepEqual(rows, expected[key as keyof typeof expected], `${label}: ${key}`);
      }
      const gone = await pg.query("SELECT to_regclass('public.team_bucket_access') AS name");
      assert.equal((gone.rows[0] as { name: string | null }).name, null, `${label}: team_bucket_access harus hilang`);
      if (scenario === 'admin') {
        await assert.rejects(async () => await pg.exec("DELETE FROM teams WHERE id = 'team-u1'"), `${label}: tim pemilik bucket tidak boleh terhapus`);
      }
      await pg.close();
    }
  }
}
console.log('Passed: team ownership migration moves buckets to the oldest admin\'s team and converts team access to per-member permissions on SQLite/D1 and PostgreSQL/Neon chains.');
