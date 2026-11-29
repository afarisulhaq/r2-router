import { neon } from '@neondatabase/serverless';
import { getTableConfig as getSqliteTableConfig } from 'drizzle-orm/sqlite-core';
import { getTableConfig as getPostgresTableConfig } from 'drizzle-orm/pg-core';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { sqliteSchema } from '../src/lib/server/db/schema/sqlite';
import { postgresSchema } from '../src/lib/server/db/schema/postgres';

type QueryResult = { results?: Array<Record<string, unknown>>; success?: boolean };
type Dialect = 'd1' | 'neon';

function runWrangler(query: string, remote: boolean): Record<string, unknown>[] {
  const args = ['x', 'wrangler', 'd1', 'execute', 'r2-hub', ...(remote ? ['--remote'] : ['--local']), '--command', query, '--json'];
  const result = Bun.spawnSync(['bun', ...args], { stdout: 'pipe', stderr: 'pipe', env: process.env });
  const output = result.stdout.toString();
  if (result.exitCode !== 0) throw new Error(result.stderr.toString().trim() || output.trim() || 'Wrangler D1 query gagal.');
  let parsed: QueryResult[];
  try {
    parsed = JSON.parse(output) as QueryResult[];
  } catch {
    throw new Error(`Wrangler mengembalikan JSON tidak valid: ${output.trim()}`);
  }
  if (parsed.some((item) => item.success === false)) throw new Error(output.trim());
  return parsed.flatMap((item) => item.results ?? []);
}

function assertColumns(
  dialect: Dialect,
  expected: Array<{ name: string; columns: string[] }>,
  actual: Map<string, Set<string>>,
) {
  const missingTables: string[] = [];
  const missingColumns: string[] = [];
  for (const table of expected) {
    const columns = actual.get(table.name);
    if (!columns) {
      missingTables.push(table.name);
      continue;
    }
    for (const column of table.columns) {
      if (!columns.has(column)) missingColumns.push(`${table.name}.${column}`);
    }
  }
  if (missingTables.length || missingColumns.length) {
    throw new Error(
      `Baseline Drizzle tidak diadopsi: schema ${dialect} belum cocok. ` +
      `Tabel hilang: ${missingTables.join(', ') || '-'}; kolom hilang: ${missingColumns.join(', ') || '-'}.`,
    );
  }
  const obsolete = ['team_users', 'bucket_access', 'team_bucket_access'].filter((name) => actual.has(name));
  if (obsolete.length) throw new Error(`Schema masih memiliki tabel legacy: ${obsolete.join(', ')}.`);
}

async function adoptD1(remote: boolean) {
  const expected = Object.values(sqliteSchema).map((table) => {
    const config = getSqliteTableConfig(table as never);
    return { name: config.name, columns: config.columns.map((column) => column.name) };
  });
  const tableRows = runWrangler(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    remote,
  );
  const names = tableRows.map((row) => String(row.name));
  const actual = new Map<string, Set<string>>();
  for (const name of names.filter((value) => value !== 'd1_migrations')) {
    const columns = runWrangler(`PRAGMA table_info("${name.replaceAll('"', '""')}")`, remote);
    actual.set(name, new Set(columns.map((column) => String(column.name))));
  }
  assertColumns('d1', expected, actual);

  const index = runWrangler(
    "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'storage_pools_team'",
    remote,
  )[0];
  if (!index || /CREATE UNIQUE INDEX/i.test(String(index.sql))) {
    throw new Error('Index storage_pools_team belum sesuai schema Drizzle (harus non-unique). Selesaikan migrasi schema lama sebelum cutover.');
  }
  if (!names.includes('d1_migrations')) {
    throw new Error('Ledger Wrangler d1_migrations tidak ditemukan; database ini bukan target D1 yang sudah dikelola Wrangler.');
  }

  runWrangler(
    "INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0000_melodic_norrin_radd.sql')",
    remote,
  );
  console.log(`Drizzle SQLite baseline ditandai sudah terpasang pada D1 ${remote ? 'remote' : 'local'}.`);
  console.log('Jalankan bun run db:migrate:d1 untuk menerapkan migration Drizzle berikutnya.');
}

async function adoptNeon() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL wajib diisi.');
  const expected = Object.values(postgresSchema).map((table) => {
    const config = getPostgresTableConfig(table as never);
    return { name: config.name, columns: config.columns.map((column) => column.name) };
  });
  const client = neon(url);
  const rows = await client.query(
    "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position",
  ) as Array<{ table_name: string; column_name: string }>;
  const actual = new Map<string, Set<string>>();
  for (const row of rows) {
    const columns = actual.get(row.table_name) ?? new Set<string>();
    columns.add(row.column_name);
    actual.set(row.table_name, columns);
  }
  assertColumns('neon', expected, actual);

  const indexRows = await client.query(
    "SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'storage_pools_team'",
  ) as Array<{ indexdef: string }>;
  if (!indexRows[0] || /CREATE UNIQUE INDEX/i.test(indexRows[0].indexdef)) {
    throw new Error('Index storage_pools_team belum sesuai schema Drizzle (harus non-unique). Selesaikan migrasi schema lama sebelum cutover.');
  }

  const baseline = readMigrationFiles({ migrationsFolder: 'drizzle/migrations/postgres' })[0];
  if (!baseline) throw new Error('Drizzle PostgreSQL baseline tidak ditemukan.');
  await client.query('CREATE SCHEMA IF NOT EXISTS drizzle');
  await client.query('CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint)');
  const existing = await client.query(
    'SELECT id FROM drizzle.__drizzle_migrations WHERE created_at = $1 OR hash = $2 LIMIT 1',
    [baseline.folderMillis, baseline.hash],
  ) as Array<{ id: number }>;
  if (existing.length === 0) {
    const latest = await client.query('SELECT MAX(created_at) AS latest FROM drizzle.__drizzle_migrations') as Array<{ latest: string | number | null }>;
    if (latest[0]?.latest && Number(latest[0].latest) > baseline.folderMillis) {
      throw new Error('Ledger Drizzle Neon lebih baru dari baseline tetapi hash baseline tidak ditemukan; perlu rekonsiliasi manual.');
    }
    await client.query(
      'INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)',
      [baseline.hash, baseline.folderMillis],
    );
  }
  console.log('Drizzle PostgreSQL baseline ditandai sudah terpasang pada Neon.');
  console.log('Jalankan bun run db:migrate:neon untuk menerapkan migration Drizzle berikutnya.');
}

const [target, ...flags] = process.argv.slice(2);
if (target === 'd1') {
  if (flags.some((flag) => flag !== '--remote') || flags.length > 1) throw new Error('Usage: bun scripts/adopt-drizzle-baseline.ts d1 [--remote]');
  await adoptD1(flags.includes('--remote'));
} else if (target === 'neon' && flags.length === 0) {
  await adoptNeon();
} else {
  throw new Error('Usage: bun scripts/adopt-drizzle-baseline.ts <d1 [--remote]|neon>');
}
