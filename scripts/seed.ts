import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleD1Proxy } from "drizzle-orm/sqlite-proxy";
import { postgresSchema } from "../src/lib/server/db/schema/postgres";
import { sqliteSchema } from "../src/lib/server/db/schema/sqlite";
import {
  seedDevelopmentData,
  seedSystemData,
  type DevelopmentSeedUser,
  type SeedDatabase,
  type SeedSchema,
} from "../src/lib/server/db/seed";

const [target, mode, ...flags] = process.argv.slice(2);

// Development-only fixture credentials. Never use this account in production.
const DEVELOPMENT_SEED_USER: DevelopmentSeedUser = {
  name: "R2 Hub Developer",
  email: "admin@example.test",
  password: "admin123",
  role: "admin",
};
if (
  !["d1", "neon"].includes(target ?? "") ||
  !["system", "development"].includes(mode ?? "")
) {
  throw new Error(
    "Usage: bun scripts/seed.ts <d1|neon> <system|development> [--remote]",
  );
}

function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Invalid numeric seed value.");
    return String(value);
  }
  if (typeof value === "string") return `'${value.replaceAll("'", "''")}'`;
  throw new Error("Unsupported D1 seed parameter type.");
}

function bindSql(sql: string, params: unknown[]) {
  let index = 0;
  const statement = sql.replace(/\?/g, () => {
    if (index >= params.length)
      throw new Error("Drizzle generated an unexpected SQL placeholder.");
    return sqlLiteral(params[index++]);
  });
  if (index !== params.length)
    throw new Error("Drizzle generated unused SQL parameters.");
  return statement;
}

let drizzle: SeedDatabase;
let schema: SeedSchema;
let dialect: "sqlite" | "postgres";

if (target === "neon") {
  const url = process.env.DATABASE_URL;
  if (!url)
    throw new Error(
      "DATABASE_URL tidak ditemukan. Isi .env atau environment variable DATABASE_URL.",
    );
  drizzle = drizzleNeon(neon(url), {
    schema: postgresSchema,
  }) as unknown as SeedDatabase;
  schema = postgresSchema;
  dialect = "postgres";
} else {
  const remote = flags.includes("--remote");
  const client = drizzleD1Proxy(
    async (sql, params) => {
      const command = bindSql(sql, params);
      const args = [
        "wrangler",
        "d1",
        "execute",
        "r2-hub",
        remote ? "--remote" : "--local",
        "--command",
        command,
      ];
      const result = Bun.spawnSync(["bun", "x", ...args], {
        stdout: "pipe",
        stderr: "pipe",
      });
      if (result.exitCode !== 0) {
        throw new Error(
          `Wrangler D1 seed gagal: ${result.stderr.toString().trim() || result.stdout.toString().trim()}`,
        );
      }
      return { rows: [] };
    },
    { schema: sqliteSchema },
  );
  drizzle = client as unknown as SeedDatabase;
  schema = sqliteSchema;
  dialect = "sqlite";
}

await seedSystemData(drizzle, schema, dialect);
if (mode === "development") {
  await seedDevelopmentData(drizzle, schema, dialect, DEVELOPMENT_SEED_USER);
  console.log(
    `Development account ensured: ${DEVELOPMENT_SEED_USER.email} (existing account data is preserved).`,
  );
}

console.log(
  `System seed completed for ${target === "d1" ? (flags.includes("--remote") ? "D1 remote" : "D1 local") : "Neon"}.`,
);
