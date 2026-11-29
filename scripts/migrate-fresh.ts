import { neon } from '@neondatabase/serverless';
import {
  assertFreshArguments,
  assertNeonDevelopmentTarget,
  orderSqliteTablesForDrop,
  quoteSqliteIdentifier,
} from './migrate-fresh-guards';

type WranglerResult = {
  results?: Array<Record<string, unknown>>;
  success?: boolean;
};

function run(command: string[], label: string) {
  const result = Bun.spawnSync(command, {
    stdout: 'pipe',
    stderr: 'pipe',
    env: process.env,
  });
  const stdout = result.stdout.toString();
  if (stdout.trim()) process.stdout.write(stdout);
  if (result.exitCode !== 0) {
    throw new Error(
      `${label} gagal: ${result.stderr.toString().trim() || stdout.trim()}`,
    );
  }
  return stdout;
}

function runWranglerQuery(query: string): WranglerResult[] {
  const output = run(
    ['bun', 'x', 'wrangler', 'd1', 'execute', 'r2-hub', '--local', '--command', query, '--json'],
    'Reset D1 local',
  );
  let result: WranglerResult[];
  try {
    result = JSON.parse(output) as WranglerResult[];
  } catch {
    throw new Error(`Wrangler mengembalikan JSON yang tidak valid: ${output.trim()}`);
  }
  if (result.some((item) => item.success === false)) {
    throw new Error(`Reset D1 local gagal: ${output.trim()}`);
  }
  return result;
}

async function resetD1Local() {
  console.log('Inspecting D1 local schema...');
  const inventory = runWranglerQuery(
    "SELECT name, type FROM sqlite_master WHERE type IN ('table', 'trigger') AND name NOT LIKE 'sqlite_%' ORDER BY type, name",
  );
  const objects = inventory.flatMap((item) => item.results ?? []);
  const tables = objects
    .filter((item) => item.type === 'table')
    .map((item) => String(item.name));
  const triggers = objects
    .filter((item) => item.type === 'trigger')
    .map((item) => String(item.name));

  if (tables.length === 0 && triggers.length === 0) {
    console.log('D1 local is already empty.');
    return;
  }

  const foreignKeysByTable: Record<string, { table: string }[]> = {};
  for (const table of tables) {
    const rows = runWranglerQuery(`PRAGMA foreign_key_list(${quoteSqliteIdentifier(table)})`)
      .flatMap((item) => item.results ?? []);
    foreignKeysByTable[table] = rows.map((row) => ({ table: String(row.table) }));
  }

  const dropOrder = orderSqliteTablesForDrop(tables, foreignKeysByTable);
  const statements = [
    ...triggers.map((name) => `DROP TRIGGER IF EXISTS ${quoteSqliteIdentifier(name)}`),
    ...dropOrder.map((name) => `DROP TABLE IF EXISTS ${quoteSqliteIdentifier(name)}`),
  ];

  runWranglerQuery(statements.join('; '));
  console.log(`Removed ${tables.length} tables and ${triggers.length} triggers from D1 local.`);
}

async function seedSystem(target: 'd1' | 'neon') {
  run(['bun', 'scripts/seed.ts', target, 'system'], 'System seed');
}

async function migrateD1Fresh() {
  console.log('Resetting D1 local database (Wrangler local state only)...');
  await resetD1Local();
  run(
    ['bun', 'x', 'wrangler', 'd1', 'migrations', 'apply', 'r2-hub', '--local'],
    'D1 local Drizzle migrations',
  );
  await seedSystem('d1');
  console.log('D1 local fresh migration completed.');
}

async function migrateNeonFresh() {
  const url = process.env.DATABASE_URL;
  const target = assertNeonDevelopmentTarget({
    databaseUrl: url ?? '',
    nodeEnv: process.env.NODE_ENV,
  });

  console.log(`Verified Neon development target: ${target.hostname}/${target.pathname.slice(1)}`);
  console.warn('WARNING: this operation permanently drops every object and row in schema public.');

  const sql = neon(url!);
  await sql.query('DROP SCHEMA public CASCADE');
  await sql.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
  await sql.query('CREATE SCHEMA public AUTHORIZATION CURRENT_USER');

  run(
    ['bun', 'x', 'drizzle-kit', 'migrate', '--config=drizzle.postgres.config.ts'],
    'Neon development migrations',
  );
  await seedSystem('neon');
  console.log('Neon development fresh migration completed.');
}

const [rawTarget, ...flags] = process.argv.slice(2);
const target = assertFreshArguments(rawTarget, flags);

if (target === 'd1') {
  await migrateD1Fresh();
} else {
  await migrateNeonFresh();
}
