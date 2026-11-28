import { Database as DatabaseSync } from 'bun:sqlite';
import fs from 'node:fs';
import { readNeonSchema } from '../scripts/migrate-d1-to-neon.mjs';
import { PGlite } from '@electric-sql/pglite';
import { queryDatabase } from '../src/lib/server/neon-db.ts';

function testPostgres() {
  const pg = new PGlite({ parsers: { 20: Number } });
  const schema = readNeonSchema().then(sql => pg.exec(sql));
  const db = queryDatabase(async queries => {
    await schema;
    return pg.transaction(async transaction => {
      const results = [];
      for (const { sql, values } of queries) {
        const result = await transaction.query(sql, values);
        results.push({ rows: result.rows, rowCount: result.affectedRows ?? result.rows.length });
      }
      return results;
    });
  });
  return Object.assign(db, { close: () => pg.close() });
}

export function testDatabase() {
  if (process.env.R2_TEST_POSTGRES === '1') return testPostgres();
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const file of fs.readdirSync('migrations').filter(name => name.endsWith('.sql')).sort()) sqlite.exec(fs.readFileSync('migrations/' + file, 'utf8'));
  const db = {
    prepare(sql) {
      const values = [];
      const query = {
        bind(...args) { values.splice(0, values.length, ...args); return query; },
        async first(column) { const row = sqlite.prepare(sql).get(...values); return column ? row?.[column] ?? null : row ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...values) }; },
        async run() { const result = sqlite.prepare(sql).run(...values); return { meta: { changes: Number(result.changes) } }; }
      };
      return query;
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try { const results = []; for (const statement of statements) results.push(await statement.run()); sqlite.exec('COMMIT'); return results; }
      catch (e) { sqlite.exec('ROLLBACK'); throw e; }
    },
    close() { sqlite.close(); }
  };
  return db;
}
