import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { Database } from 'bun:sqlite';
import { PGlite } from '@electric-sql/pglite';
import {
  assertFreshArguments,
  assertNeonDevelopmentTarget,
  orderSqliteTablesForDrop,
  quoteSqliteIdentifier,
} from '../scripts/migrate-fresh-guards';

const neonUrl = 'postgresql://dev:secret@ep-r2hub-dev-pooler.c-5.ap-southeast-1.aws.neon.tech/r2hub_dev?sslmode=require';

function connectionInsert(id: string, quotaBytes: number) {
  return {
    id,
    name: id,
    accountId: 'same-account',
    bucket: 'same-bucket',
    jurisdiction: '',
    accessKeyCipher: 'cipher',
    secretKeyCipher: 'cipher',
    createdAt: '2026-11-29T00:00:00Z',
    quotaBytes,
  };
}

assert.equal(assertFreshArguments('d1', []), 'd1');
assert.equal(assertFreshArguments('neon', []), 'neon');
assert.throws(() => assertFreshArguments('d1', ['--remote']), /tidak menerima flag tambahan/);
assert.throws(() => assertFreshArguments('neon', ['--force']), /tidak menerima flag tambahan/);
assert.throws(() => assertFreshArguments('production', []), /Usage:/);

const parsed = assertNeonDevelopmentTarget({
  databaseUrl: neonUrl,
  nodeEnv: 'development',
});
assert.equal(parsed.hostname, 'ep-r2hub-dev-pooler.c-5.ap-southeast-1.aws.neon.tech');
assert.equal(parsed.pathname, '/r2hub_dev');
assert.throws(() => assertNeonDevelopmentTarget({
  databaseUrl: neonUrl,
  nodeEnv: 'production',
}), /NODE_ENV harus bernilai development/);
assert.throws(() => assertNeonDevelopmentTarget({
  databaseUrl: neonUrl,
  nodeEnv: undefined,
}), /NODE_ENV harus bernilai development/);

assert.throws(() => assertNeonDevelopmentTarget({
  databaseUrl: '',
  nodeEnv: 'development',
}), /DATABASE_URL wajib diisi/);
assert.throws(() => assertNeonDevelopmentTarget({
  databaseUrl: 'https://example.com/r2hub_dev',
  nodeEnv: 'development',
}), /protokol PostgreSQL/);
assert.throws(() => assertNeonDevelopmentTarget({
  databaseUrl: 'not-a-url',
  nodeEnv: 'development',
}), /URL PostgreSQL yang valid/);
assert.throws(() => assertNeonDevelopmentTarget({
  databaseUrl: 'postgresql://dev:secret@localhost/r2hub_dev',
  nodeEnv: 'development',
}), /endpoint dan database Neon yang valid/);

const dropOrder = orderSqliteTablesForDrop(
  ['parent', 'child', 'grandchild', 'unrelated'],
  {
    parent: [],
    child: [{ table: 'parent' }],
    grandchild: [{ table: 'child' }],
    unrelated: [],
  },
);
assert.ok(dropOrder.indexOf('grandchild') < dropOrder.indexOf('child'));
assert.ok(dropOrder.indexOf('child') < dropOrder.indexOf('parent'));
assert.throws(() => orderSqliteTablesForDrop(
  ['first', 'second'],
  { first: [{ table: 'second' }], second: [{ table: 'first' }] },
), /siklus foreign key/);
assert.equal(quoteSqliteIdentifier('odd"table'), '"odd""table"');

// Exercise the complete D1 migration chain and its custom invariant on SQLite.
const sqlite = new Database(':memory:');
sqlite.exec('PRAGMA foreign_keys = ON');
for (const file of readdirSync('migrations').filter((name) => name.endsWith('.sql')).sort()) {
  sqlite.exec(readFileSync(`migrations/${file}`, 'utf8'));
}
const d1First = connectionInsert('d1-first', 1);
sqlite.query('INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at,quota_bytes) VALUES (?,?,?,?,?,?,?,?,?)').run(d1First.id, d1First.name, d1First.accountId, d1First.bucket, d1First.jurisdiction, d1First.accessKeyCipher, d1First.secretKeyCipher, d1First.createdAt, d1First.quotaBytes);
const d1Second = connectionInsert('d1-second', 0);
assert.throws(() => sqlite.query('INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at,quota_bytes) VALUES (?,?,?,?,?,?,?,?,?)').run(d1Second.id, d1Second.name, d1Second.accountId, d1Second.bucket, d1Second.jurisdiction, d1Second.accessKeyCipher, d1Second.secretKeyCipher, d1Second.createdAt, d1Second.quotaBytes), /R2_QUOTA_ALIAS/);
sqlite.close();

// Exercise the complete Drizzle PostgreSQL chain, including its quota-alias trigger.
const postgres = new PGlite();
try {
  await postgres.exec('CREATE SCHEMA drizzle; CREATE TABLE drizzle.__drizzle_migrations (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint NOT NULL)');
  await postgres.exec('DROP SCHEMA public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public AUTHORIZATION CURRENT_USER');
  const migrationLedger = await postgres.query("SELECT to_regclass('drizzle.__drizzle_migrations') AS ledger");
  assert.equal((migrationLedger.rows[0] as { ledger: string | null } | undefined)?.ledger, null, 'fresh reset must remove the Drizzle migration ledger');
  for (const file of readdirSync('drizzle/migrations/postgres').filter((name) => name.endsWith('.sql')).sort()) {
    postgres.exec(readFileSync(`drizzle/migrations/postgres/${file}`, 'utf8').replaceAll('--> statement-breakpoint', ''));
  }
  const pgFirst = connectionInsert('pg-first', 1);
  await postgres.query(
    'INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at,quota_bytes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [pgFirst.id, pgFirst.name, pgFirst.accountId, pgFirst.bucket, pgFirst.jurisdiction, pgFirst.accessKeyCipher, pgFirst.secretKeyCipher, pgFirst.createdAt, pgFirst.quotaBytes],
  );
  const pgSecond = connectionInsert('pg-second', 0);
  await assert.rejects(() => postgres.query(
    'INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at,quota_bytes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [pgSecond.id, pgSecond.name, pgSecond.accountId, pgSecond.bucket, pgSecond.jurisdiction, pgSecond.accessKeyCipher, pgSecond.secretKeyCipher, pgSecond.createdAt, pgSecond.quotaBytes],
  ), /R2_QUOTA_ALIAS/);
} finally {
  await postgres.close();
}

console.log('Passed: fresh target guards, Neon environment validation, SQLite reset ordering, and D1/Neon migration invariants.');
