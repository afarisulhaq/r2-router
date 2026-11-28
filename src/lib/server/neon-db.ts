import { neon, types } from '@neondatabase/serverless';

type Row = Record<string, unknown>;
type Result = { rows: Row[]; rowCount: number | null };
type Query = { sql: string; values: unknown[] };

export function postgresQuery(source: string, values: unknown[]): Query {
  const ignore = /\bINSERT OR IGNORE\b/i.test(source);
  let index = 0;
  const sql = source
    .replace(/\bINSERT OR IGNORE\b/gi, 'INSERT')
    .replace(/\bjson_each\(\?\)/g, 'jsonb_array_elements(CAST(? AS jsonb))')
    .replace(/json_extract\((\w+(?:\.\w+)?), '\$\.(\w+)'\)/g, (_match, value, property) => {
      const field = `(${value}->>'${property}')`;
      if (property === 'size') return `${field}::bigint`;
      if (property === 'capacity' || property === 'failure') return `${field}::boolean::int`;
      return field;
    })
    .replace(/lower\(hex\(randomblob\(16\)\)\)/g, 'gen_random_uuid()::text')
    .replace(/\browid\b/g, 'ctid')
    .replace(/\bcursor IS \?/g, 'cursor IS NOT DISTINCT FROM ?')
    .replace(/\bi\.generation IS NOT q\.(generation|scan_id)\b/g, 'i.generation IS DISTINCT FROM q.$1')
    .replace(/\bNOT q\.dirty\b/g, 'q.dirty = 0')
    .replace(/(objects = objects - )(EXISTS \([\s\S]*?\)) WHERE/g, '$1($2)::int WHERE')
    .replace(/(objects = objects \+ \(NOT EXISTS \([\s\S]*?\)\)) WHERE/g, '$1::int WHERE')
    .replace(/\bAS ([a-z][a-zA-Z]*[A-Z][a-zA-Z]*)\b/g, 'AS "$1"')
    .replace(/\? IS NULL/g, 'CAST(? AS text) IS NULL')
    .replace(/\? (?=\+ \()/g, 'CAST(? AS bigint) ')
    .replace(/\?/g, () => '$' + ++index);
  if (index !== values.length) throw new Error('Jumlah parameter database tidak cocok.');
  return { sql: sql + (ignore ? ' ON CONFLICT DO NOTHING' : ''), values };
}

export function queryDatabase(execute: (queries: Query[]) => Promise<Result[]>) {
  class Statement {
    constructor(readonly source: string, readonly values: unknown[] = []) {}
    bind(...values: unknown[]) { return new Statement(this.source, values); }
    query() { return postgresQuery(this.source, this.values); }
    async first(column?: string) {
      const [result] = await execute([this.query()]);
      const row = result.rows[0] && Object.fromEntries(Object.entries(result.rows[0]).map(([key, value]) => [key, typeof value === 'boolean' ? Number(value) : value]));
      return column ? row?.[column] ?? null : row ?? null;
    }
    async all() {
      const [result] = await execute([this.query()]);
      const rows = result.rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'boolean' ? Number(value) : value])));
      return { results: rows, meta: { changes: result.rowCount ?? 0 } };
    }
    async run() { return this.all(); }
  }
  return {
    prepare: (source: string) => new Statement(source),
    async batch(statements: Statement[]) {
      return (await execute(statements.map(statement => statement.query())))
        .map(result => ({ results: result.rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'boolean' ? Number(value) : value]))), meta: { changes: result.rowCount ?? 0 } }));
    }
  } as unknown as D1Database;
}

types.setTypeParser(20, Number);

export function neonDatabase(url: string) {
  const client = neon(url, { fullResults: true });
  return queryDatabase(async queries => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await client.transaction(queries.map(({ sql, values }) => client.query(sql, values)), { isolationLevel: 'Serializable' });
      } catch (cause) {
        if (!(cause instanceof Error) || !('code' in cause) || !['40001', '40P01'].includes(String(cause.code)) || attempt === 3) throw cause;
        await new Promise(resolve => setTimeout(resolve, 10 * 2 ** attempt));
      }
    }
  });
}
