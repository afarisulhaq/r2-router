export type SqliteForeignKey = {
  table: string;
};

export type NeonDevelopmentTarget = {
  databaseUrl: string;
  nodeEnv: string | undefined;
};

export function assertNeonDevelopmentTarget({
  databaseUrl,
  nodeEnv,
}: NeonDevelopmentTarget): URL {
  if (nodeEnv !== 'development') {
    throw new Error('Fresh Neon ditolak: NODE_ENV harus bernilai development.');
  }

  if (!databaseUrl) {
    throw new Error('Fresh Neon ditolak: DATABASE_URL wajib diisi.');
  }

  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error('Fresh Neon ditolak: DATABASE_URL bukan URL PostgreSQL yang valid.');
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('Fresh Neon ditolak: DATABASE_URL harus menggunakan protokol PostgreSQL.');
  }

  const host = url.hostname.toLowerCase();
  let database: string;
  try {
    database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  } catch {
    throw new Error('Fresh Neon ditolak: nama database pada DATABASE_URL tidak valid.');
  }

  if (!host.endsWith('.neon.tech') || !database) {
    throw new Error('Fresh Neon ditolak: DATABASE_URL harus menunjuk ke endpoint dan database Neon yang valid.');
  }

  return url;
}

export function assertFreshArguments(target: string | undefined, flags: string[]) {
  if (target !== 'd1' && target !== 'neon') {
    throw new Error('Usage: bun scripts/migrate-fresh.ts <d1|neon>');
  }
  if (flags.length > 0) {
    throw new Error('db:migrate:fresh tidak menerima flag tambahan; D1 remote tidak didukung.');
  }
  return target;
}

/** Returns a child-before-parent order, safe for dropping SQLite tables with FK enforcement. */
export function orderSqliteTablesForDrop(
  tableNames: string[],
  foreignKeysByTable: Record<string, SqliteForeignKey[]>,
): string[] {
  const tables = new Set(tableNames);
  const parentsByChild = new Map<string, string[]>();
  const childrenByParent = new Map<string, string[]>();
  const incoming = new Map(tableNames.map((name) => [name, 0]));

  for (const child of tableNames) {
    const parents = (foreignKeysByTable[child] ?? [])
      .map(({ table }) => table)
      .filter((parent) => tables.has(parent));
    parentsByChild.set(child, parents);
    for (const parent of parents) {
      const children = childrenByParent.get(parent) ?? [];
      children.push(child);
      childrenByParent.set(parent, children);
      incoming.set(parent, (incoming.get(parent) ?? 0) + 1);
    }
  }

  const ready = tableNames.filter((name) => incoming.get(name) === 0);
  const ordered: string[] = [];

  while (ready.length > 0) {
    const child = ready.shift()!;
    ordered.push(child);
    for (const parent of parentsByChild.get(child) ?? []) {
      const next = (incoming.get(parent) ?? 0) - 1;
      incoming.set(parent, next);
      if (next === 0) ready.push(parent);
    }
  }

  if (ordered.length !== tableNames.length) {
    throw new Error('Fresh D1 dibatalkan: ditemukan siklus foreign key pada tabel SQLite.');
  }

  return ordered;
}

export function quoteSqliteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}
