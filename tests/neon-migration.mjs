import assert from 'node:assert/strict';
import { Database } from 'bun:sqlite';
import { PGlite } from '@electric-sql/pglite';
import { readFile, rm } from 'node:fs/promises';
import { migrateD1Snapshot, importD1IntoPostgres, readNeonSchema } from '../scripts/migrate-d1-to-neon.mjs';

const file = `/tmp/r2-neon-migration-${crypto.randomUUID()}.sqlite`;
const sqlite = new Database(file);
sqlite.exec('PRAGMA foreign_keys = ON');
for (const name of (await import('node:fs')).readdirSync('migrations').filter(name => name.endsWith('.sql')).sort()) {
  sqlite.exec(await readFile(`migrations/${name}`, 'utf8'));
}
sqlite.query('INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at) VALUES (?,?,?,?,?,?,?,?)')
  .run('snapshot-bucket', 'Snapshot', 'a'.repeat(32), 'physical', '', 'encrypted-access', 'encrypted-secret', '2026-01-01T00:00:00Z');
sqlite.query('INSERT INTO team_users (id,name,email,password_hash,password_salt,created_at) VALUES (?,?,?,?,?,?)')
  .run('snapshot-user', 'User', 'snapshot@example.test', 'hash', 'salt', '2026-01-01T00:00:00Z');
sqlite.close();

const counts = await migrateD1Snapshot(file, async (snapshotCounts, rows) => {
  assert.equal(snapshotCounts.connections, 1);
  const pg = new PGlite({ parsers: { 20: Number } });
  try {
    await pg.transaction(async client => {
      const transaction = {
        unsafe(query, values) {
          if (!values && /CREATE TABLE/i.test(query)) return { simple: () => client.exec(query) };
          return client.query(query, values).then(result => result.rows);
        }
      };
      await importD1IntoPostgres(transaction, snapshotCounts, rows, await readNeonSchema());
    });
    const result = await pg.query('SELECT id, bucket FROM connections');
    assert.deepEqual(result.rows, [{ id: 'snapshot-bucket', bucket: 'physical' }]);
    assert.equal((await pg.query('SELECT COUNT(*)::int AS count FROM team_users')).rows[0].count, 1);
    await assert.rejects(() => pg.transaction(client => importD1IntoPostgres({ unsafe: (query, values) => {
      if (!values && /CREATE TABLE/i.test(query)) return { simple: () => client.exec(query) };
      return client.query(query, values).then(result => result.rows);
    } }, snapshotCounts, rows, '')), /Target sudah memiliki schema/);
  } finally { await pg.close(); }
});
assert.equal(counts.connections, 1);
await rm(file, { force: true });
console.log('Passed: SQLite snapshot preflight, empty Neon import transaction, row counts, and nonempty target rejection.');
