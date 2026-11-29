import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Database } from 'bun:sqlite';
import { PGlite } from '@electric-sql/pglite';

// Migrasi 0004 (Drizzle) / 0017 (D1) / 0007 (Neon): bucket_access per pengguna → team_bucket_access per tim.
// Data lama harus tetap berlaku: setiap pengguna mendapat tim pribadi dan izin lamanya pindah ke tim itu.
const files = (dir: string, until?: string) => fs.readdirSync(dir).filter(name => name.endsWith('.sql')).sort().filter(name => !until || name < until);
const read = (dir: string, name: string) => fs.readFileSync(`${dir}/${name}`, 'utf8').replaceAll('--> statement-breakpoint', '');

type Chain = { label: string; dir: string; before: string; kind: 'sqlite' | 'postgres' };
const chains: Chain[] = [
  { label: 'drizzle sqlite', dir: 'drizzle/migrations/sqlite', before: '0004', kind: 'sqlite' },
  { label: 'd1 legacy', dir: 'migrations', before: '0017', kind: 'sqlite' },
  { label: 'drizzle postgres', dir: 'drizzle/migrations/postgres', before: '0004', kind: 'postgres' },
  { label: 'neon legacy', dir: 'migrations/neon', before: '0007', kind: 'postgres' }
];

for (const chain of chains) {
  const next = files(chain.dir).find(name => name.startsWith(chain.before));
  assert.ok(next, `${chain.label}: migrasi ${chain.before} tidak ditemukan`);
  const previous = files(chain.dir, chain.before);
  const seed = [
    "INSERT INTO connections (id, name, account_id, bucket, access_key_cipher, secret_key_cipher, created_at) VALUES ('c1', 'one', 'acct', 'one', 'x', 'x', 'now')",
    "INSERT INTO connections (id, name, account_id, bucket, access_key_cipher, secret_key_cipher, created_at) VALUES ('c2', 'two', 'acct', 'two', 'x', 'x', 'now')",
    "INSERT INTO users (id, name, email, password_hash, password_salt, created_at) VALUES ('u1', 'Ann', 'ann@example.test', 'h', 's', '2026-01-01T00:00:00.000Z')",
    "INSERT INTO users (id, name, email, password_hash, password_salt, created_at) VALUES ('u2', 'Bo', 'bo@example.test', 'h', 's', '2026-01-02T00:00:00.000Z')",
    "INSERT INTO users (id, name, email, password_hash, password_salt, created_at) VALUES ('u3', 'No Access', 'na@example.test', 'h', 's', '2026-01-03T00:00:00.000Z')",
    "INSERT INTO bucket_access (user_id, connection_id, permission) VALUES ('u1', 'c1', 'write')",
    "INSERT INTO bucket_access (user_id, connection_id, permission) VALUES ('u2', 'c1', 'read')",
    "INSERT INTO bucket_access (user_id, connection_id, permission) VALUES ('u2', 'c2', 'read')"
  ];
  const checks = {
    teams: 'SELECT id, name, personal FROM teams ORDER BY id',
    members: 'SELECT team_id, user_id, role FROM team_members ORDER BY team_id',
    access: 'SELECT team_id, connection_id, permission FROM team_bucket_access ORDER BY team_id, connection_id'
  };
  const expected = {
    teams: [{ id: 'team-u1', name: "Ann's team", personal: 1 }, { id: 'team-u2', name: "Bo's team", personal: 1 }, { id: 'team-u3', name: "No Access's team", personal: 1 }],
    members: [{ team_id: 'team-u1', user_id: 'u1', role: 'owner' }, { team_id: 'team-u2', user_id: 'u2', role: 'owner' }, { team_id: 'team-u3', user_id: 'u3', role: 'owner' }],
    access: [
      { team_id: 'team-u1', connection_id: 'c1', permission: 'write' },
      { team_id: 'team-u2', connection_id: 'c1', permission: 'read' },
      { team_id: 'team-u2', connection_id: 'c2', permission: 'read' }
    ]
  };

  if (chain.kind === 'sqlite') {
    const db = new Database(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    for (const name of previous) db.exec(read(chain.dir, name));
    for (const statement of seed) db.exec(statement);
    db.exec(read(chain.dir, next));
    for (const [key, query] of Object.entries(checks)) {
      const rows = db.query(query).all() as Record<string, unknown>[];
      assert.deepEqual(rows.map(row => ({ ...row, ...('personal' in row ? { personal: Number(row.personal) } : {}) })), expected[key as keyof typeof expected], `${chain.label}: ${key}`);
    }
    assert.equal(db.query("SELECT COUNT(*) AS total FROM sqlite_master WHERE name = 'bucket_access'").get()?.['total' as never], 0, `${chain.label}: bucket_access harus hilang`);
    assert.deepEqual(db.query('PRAGMA foreign_key_check').all(), [], `${chain.label}: foreign key`);
    // Menghapus bucket/pengguna tetap membersihkan izin lewat ON DELETE CASCADE.
    db.exec("DELETE FROM connections WHERE id = 'c2'");
    assert.equal((db.query('SELECT COUNT(*) AS total FROM team_bucket_access').get() as { total: number }).total, 2);
    db.exec("DELETE FROM users WHERE id = 'u1'");
    assert.equal((db.query("SELECT COUNT(*) AS total FROM team_members WHERE user_id = 'u1'").get() as { total: number }).total, 0);
    db.close();
  } else {
    const pg = new PGlite({ parsers: { 20: Number } });
    for (const name of previous) await pg.exec(read(chain.dir, name));
    for (const statement of seed) await pg.exec(statement);
    await pg.exec(read(chain.dir, next));
    for (const [key, query] of Object.entries(checks)) {
      const { rows } = await pg.query<Record<string, unknown>>(query);
      assert.deepEqual(rows, expected[key as keyof typeof expected], `${chain.label}: ${key}`);
    }
    const gone = await pg.query("SELECT to_regclass('public.bucket_access') AS name");
    assert.equal((gone.rows[0] as { name: string | null }).name, null, `${chain.label}: bucket_access harus hilang`);
    await pg.close();
  }
}
console.log('Passed: bucket_access → team_bucket_access migration keeps every user\'s access on SQLite/D1 and PostgreSQL/Neon chains.');
