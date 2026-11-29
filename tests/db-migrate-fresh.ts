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
    quotaObjects: 0,
    quotaDailyWrites: 0,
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

type DialectAdapter = {
  insert: (row: ReturnType<typeof connectionInsert>) => Promise<void>;
  update: (id: string, values: Partial<Pick<ReturnType<typeof connectionInsert>, 'accountId' | 'bucket' | 'jurisdiction' | 'quotaBytes'>> & { quotaObjects?: number; quotaDailyWrites?: number }) => Promise<void>;
};

async function assertQuotaAliasInvariant(label: string, adapter: DialectAdapter) {
  const row = (id: string, overrides: Partial<ReturnType<typeof connectionInsert>> = {}) => ({
    ...connectionInsert(id, 0),
    ...overrides,
  });
  const expectAliasError = async (operation: () => Promise<void>) => {
    await assert.rejects(operation, /R2_QUOTA_ALIAS/, `${label}: expected R2_QUOTA_ALIAS`);
  };

  // Duplicate physical buckets are allowed while neither connection has an active quota.
  await adapter.insert(row(`${label}-free-a`));
  await adapter.insert(row(`${label}-free-b`, { accountId: 'SAME-ACCOUNT' }));

  // INSERT is rejected if either the existing connection or the new alias has a quota.
  await adapter.insert(row(`${label}-quota-account`, { accountId: 'quota-account', quotaBytes: 10 }));
  await expectAliasError(() => adapter.insert(row(`${label}-blocked-by-existing`, { accountId: 'QUOTA-ACCOUNT' })));
  await adapter.insert(row(`${label}-no-quota-account`, { accountId: 'new-quota-account' }));
  await expectAliasError(() => adapter.insert(row(`${label}-blocked-by-new`, { accountId: 'NEW-QUOTA-ACCOUNT', quotaObjects: 1 })));

  // Activating a quota on an existing alias must fail.
  await adapter.insert(row(`${label}-quota-update-a`, { accountId: 'quota-update' }));
  await adapter.insert(row(`${label}-quota-update-b`, { accountId: 'QUOTA-UPDATE' }));
  await expectAliasError(() => adapter.update(`${label}-quota-update-b`, { quotaBytes: 1 }));

  await adapter.insert(row(`${label}-quota-object-a`, { accountId: 'quota-object-update' }));
  await adapter.insert(row(`${label}-quota-object-b`, { accountId: 'QUOTA-OBJECT-UPDATE' }));
  await expectAliasError(() => adapter.update(`${label}-quota-object-b`, { quotaObjects: 1 }));

  await adapter.insert(row(`${label}-quota-daily-a`, { accountId: 'quota-daily-update' }));
  await adapter.insert(row(`${label}-quota-daily-b`, { accountId: 'QUOTA-DAILY-UPDATE' }));
  await expectAliasError(() => adapter.update(`${label}-quota-daily-b`, { quotaDailyWrites: 1 }));

  // Changing any physical-bucket identity field into an occupied bucket must fail,
  // even when the row being changed has no quota of its own.
  await adapter.insert(row(`${label}-account-target`, { accountId: 'target-account', bucket: 'account-target', quotaBytes: 1 }));
  await adapter.insert(row(`${label}-account-source`, { accountId: 'source-account', bucket: 'account-source' }));
  await expectAliasError(() => adapter.update(`${label}-account-source`, { accountId: 'TARGET-ACCOUNT', bucket: 'account-target' }));

  await adapter.insert(row(`${label}-bucket-target`, { accountId: 'bucket-target', bucket: 'occupied', quotaDailyWrites: 1 }));
  await adapter.insert(row(`${label}-bucket-source`, { accountId: 'bucket-target', bucket: 'free' }));
  await expectAliasError(() => adapter.update(`${label}-bucket-source`, { bucket: 'occupied' }));

  await adapter.insert(row(`${label}-jurisdiction-target`, { accountId: 'jurisdiction-target', bucket: 'same', jurisdiction: 'eu', quotaObjects: 1 }));
  await adapter.insert(row(`${label}-jurisdiction-source`, { accountId: 'jurisdiction-target', bucket: 'same', jurisdiction: 'us' }));
  await expectAliasError(() => adapter.update(`${label}-jurisdiction-source`, { jurisdiction: 'eu' }));

  // Moving a quota-enabled row into another row's physical bucket must also fail.
  await adapter.insert(row(`${label}-move-target`, { accountId: 'move-target', bucket: 'occupied' }));
  await adapter.insert(row(`${label}-move-source`, { accountId: 'move-source', bucket: 'free', quotaBytes: 2 }));
  await expectAliasError(() => adapter.update(`${label}-move-source`, { accountId: 'move-target', bucket: 'occupied' }));

  // Updating the identity of an active quota row to an unused physical bucket remains valid.
  await adapter.update(`${label}-move-source`, { accountId: 'unused-account', bucket: 'unused-bucket' });
}

// Exercise the complete Drizzle SQLite migration chain and all quota-alias mutation paths.
const sqlite = new Database(':memory:');
sqlite.exec('PRAGMA foreign_keys = ON');
for (const file of readdirSync('drizzle/migrations/sqlite').filter((name) => name.endsWith('.sql')).sort()) {
  sqlite.exec(readFileSync(`drizzle/migrations/sqlite/${file}`, 'utf8'));
}
const sqliteAdapter: DialectAdapter = {
  insert: async (row) => {
    sqlite.query(`INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at,quota_bytes,quota_objects,quota_daily_writes) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(row.id, row.name, row.accountId, row.bucket, row.jurisdiction, row.accessKeyCipher, row.secretKeyCipher, row.createdAt, row.quotaBytes, row.quotaObjects ?? 0, row.quotaDailyWrites ?? 0);
  },
  update: async (id, values) => {
    const columns: Record<string, string> = { accountId: 'account_id', bucket: 'bucket', jurisdiction: 'jurisdiction', quotaBytes: 'quota_bytes', quotaObjects: 'quota_objects', quotaDailyWrites: 'quota_daily_writes' };
    const entries = Object.entries(values).filter(([key]) => key in columns);
    sqlite.query(`UPDATE connections SET ${entries.map(([key]) => `${columns[key]} = ?`).join(', ')} WHERE id = ?`)
      .run(...entries.map(([, value]) => value), id);
  },
};
await assertQuotaAliasInvariant('sqlite', sqliteAdapter);
sqlite.close();

// Exercise the complete Drizzle PostgreSQL chain with the exact same invariant scenarios.
const postgres = new PGlite();
try {
  await postgres.exec('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public AUTHORIZATION CURRENT_USER');
  for (const file of readdirSync('drizzle/migrations/postgres').filter((name) => name.endsWith('.sql')).sort()) {
    await postgres.exec(readFileSync(`drizzle/migrations/postgres/${file}`, 'utf8').replaceAll('--> statement-breakpoint', ''));
  }
  const postgresAdapter: DialectAdapter = {
    insert: async (row) => {
      await postgres.query(
        'INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at,quota_bytes,quota_objects,quota_daily_writes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        [row.id, row.name, row.accountId, row.bucket, row.jurisdiction, row.accessKeyCipher, row.secretKeyCipher, row.createdAt, row.quotaBytes, row.quotaObjects ?? 0, row.quotaDailyWrites ?? 0],
      );
    },
    update: async (id, values) => {
      const columns: Record<string, string> = { accountId: 'account_id', bucket: 'bucket', jurisdiction: 'jurisdiction', quotaBytes: 'quota_bytes', quotaObjects: 'quota_objects', quotaDailyWrites: 'quota_daily_writes' };
      const entries = Object.entries(values).filter(([key]) => key in columns);
      const assignments = entries.map(([key], index) => `${columns[key]} = $${index + 1}`).join(', ');
      await postgres.query(`UPDATE connections SET ${assignments} WHERE id = $${entries.length + 1}`, [...entries.map(([, value]) => value), id]);
    },
  };
  await assertQuotaAliasInvariant('postgres', postgresAdapter);
} finally {
  await postgres.close();
}

console.log('Passed: fresh target guards, Neon environment validation, SQLite reset ordering, and matching SQLite/PostgreSQL quota-alias INSERT/UPDATE invariants.');
