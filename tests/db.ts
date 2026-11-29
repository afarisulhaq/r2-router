import { Database as DatabaseSync } from 'bun:sqlite';
import fs from 'node:fs';
import { readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { queryDatabase, type Query, type QueryResult } from './d1-adapter';
import type { SQLQueryBindings } from 'bun:sqlite';
import { drizzle as drizzleBun } from 'drizzle-orm/bun-sqlite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
type BatchQuery = { toSQL(): { sql: string; params: unknown[] }; run(): unknown };
type SqliteDrizzle = ReturnType<typeof drizzleBun> & { batch: (queries: BatchQuery[]) => Promise<unknown[]> };
type TestStatement = { bind: (...values: SQLQueryBindings[]) => TestStatement; first<T = Record<string, unknown>>(column?: string): Promise<T | null>; all<T = Record<string, unknown>>(): Promise<{ results: T[] }>; raw(): unknown[][]; run(): Promise<{ meta: { changes: number } }> };
type TestDatabase = { prepare: (sql: string) => TestStatement; batch: (statements: TestStatement[]) => Promise<unknown[]>; drizzle: SqliteDrizzle; schema: typeof sqliteSchema; dialect: 'sqlite' | 'postgres'; close: () => void | Promise<void> };
import { sqliteSchema } from '../src/lib/server/db/schema/sqlite/index.ts';
import { postgresSchema } from '../src/lib/server/db/schema/postgres/index.ts';

function testPostgres(): TestDatabase {
  const pg = new PGlite({ parsers: { 20: Number } });
  const schema = Promise.resolve().then(() => {
    for (const file of readdirSync('drizzle/migrations/postgres').filter(name => name.endsWith('.sql')).sort()) {
      pg.exec(fs.readFileSync('drizzle/migrations/postgres/' + file, 'utf8').replaceAll('--> statement-breakpoint', ''));
    }
  });
  const drizzle = drizzlePglite(pg, { schema: postgresSchema }) as unknown as SqliteDrizzle;
  Object.assign(drizzle, { batch: (async (queries: BatchQuery[]) => pg.transaction(async tx => {
    const results = [];
    for (const query of queries) { const built = query.toSQL(); results.push(await tx.query(built.sql, built.params)); }
    return results;
  })) as SqliteDrizzle['batch'] });
  const db = queryDatabase(async (queries: Query[]): Promise<QueryResult[]> => {
    await schema;
    return pg.transaction(async transaction => {
      const results = [];
      for (const { sql, values } of queries) {
        const result = await transaction.query(sql, values);
        results.push({ rows: result.rows as Record<string, unknown>[], rowCount: result.affectedRows ?? result.rows.length });
      }
      return results;
    });
  });
  return Object.assign(db, { drizzle, schema: postgresSchema as unknown as typeof sqliteSchema, dialect: 'postgres' as const, close: () => pg.close() }) as unknown as TestDatabase;
}

export function testDatabase(): TestDatabase {
  if (process.env.R2_TEST_POSTGRES === '1') return testPostgres();
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync('drizzle/migrations/sqlite').filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(fs.readFileSync('drizzle/migrations/sqlite/' + file, 'utf8').replaceAll('--> statement-breakpoint', ''));
  }
  const drizzle = Object.assign(drizzleBun(sqlite, { schema: sqliteSchema }), { batch: async (queries: BatchQuery[]) => sqlite.transaction(() => queries.map(query => query.run()))() }) as SqliteDrizzle;
  const db = {
    prepare(sql: string): TestStatement {
      const values: SQLQueryBindings[] = [];
      const query: TestStatement = {
        bind(...args: SQLQueryBindings[]) { values.splice(0, values.length, ...args); return query; },
        async first<T = Record<string, unknown>>(column?: string) { const row = sqlite.prepare(sql).get(...values) as Record<string, unknown> | undefined; return (column ? row?.[column] ?? null : row ?? null) as T | null; },
        async all<T = Record<string, unknown>>() { return { results: sqlite.prepare(sql).all(...values) as T[] }; },
        raw() { return sqlite.prepare(sql).all(...values).map(row => Object.values(row as Record<string, unknown>)); },
        async run() { const result = sqlite.prepare(sql).run(...values); return { meta: { changes: Number(result.changes) } }; }
      };
      return query;
    },
    async batch(statements: TestStatement[]): Promise<unknown[]> {
      sqlite.exec('BEGIN');
      try { const results = []; for (const statement of statements) results.push(await statement.run()); sqlite.exec('COMMIT'); return results; }
      catch (e) { sqlite.exec('ROLLBACK'); throw e; }
    },
    close() { sqlite.close(); }
  };
  return Object.assign(db, { drizzle, schema: sqliteSchema, dialect: 'sqlite' as const }) as unknown as TestDatabase;
}
