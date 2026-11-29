# Database architecture and migrations

## Runtime

All application database reads and writes use Drizzle ORM.

- Cloudflare D1 uses `drizzle-orm/d1` and `src/lib/server/db/schema/sqlite/index.ts`.
- Neon uses `drizzle-orm/neon-http` and `src/lib/server/db/schema/postgres/index.ts`.
- The runtime database factory is `src/lib/server/db/index.ts`.

Offline snapshot inspection may use `bun:sqlite`; this is not a runtime database adapter.

## Single migration source

Drizzle is the only schema and migration source:

| Database | Schema | Migration directory | Apply command |
| --- | --- | --- | --- |
| D1 / SQLite | `src/lib/server/db/schema/sqlite/` | `drizzle/migrations/sqlite/` | `bun run db:migrate:d1` (Wrangler applies Drizzle-generated SQL) |
| Neon / PostgreSQL | `src/lib/server/db/schema/postgres/` | `drizzle/migrations/postgres/` | `bun run db:migrate:neon` |

Wrangler's `migrations_dir` points to `drizzle/migrations/sqlite`. Wrangler remains the D1 transport and migration ledger; migration files are generated and maintained by Drizzle Kit. Do not create a second hand-maintained D1 migration history.

Generated baseline migrations create the complete current schema. Custom database invariants that Drizzle schema declarations cannot express (currently the quota-alias triggers) live in named Drizzle custom SQL migrations in the same dialect directories. Keep both dialects behaviorally equivalent.

## Existing database cutover

The old root `migrations/` directory has been retired. Existing databases must adopt the Drizzle baseline before applying subsequent Drizzle migrations; otherwise the baseline would try to create tables that already exist.

1. Before deploying this cutover, make sure every existing database has completed the final legacy schema change. In particular, D1 must have the non-unique `storage_pools_team` index introduced by the final legacy migration.
2. Back up the database and verify the target environment.
3. For an existing D1 database, run `bun run db:adopt:d1` for local D1 or `bun run db:adopt:d1:remote` for the configured remote D1. The script checks all Drizzle tables and columns plus the storage-pool index before marking the Drizzle baseline as already applied in Wrangler's ledger.
4. For an existing Neon database, set `DATABASE_URL`, then run `bun run db:adopt:neon`. The script validates all expected tables, columns, and the storage-pool index before recording the exact Drizzle baseline hash and timestamp.
5. Apply follow-up migrations with `bun run db:migrate:d1` or `bun run db:migrate:neon`.
6. Do not run the baseline against an existing database without completing the matching adoption step.

The adoption scripts do not alter application tables or data. They only validate the current schema and mark the generated baseline as applied. They intentionally reject incomplete or obsolete schemas rather than attempting an implicit data migration. Do not use the adoption commands on a fresh empty database; use the normal migration command instead.

For a new empty database, run the relevant migration command directly. D1 uses Wrangler with the configured Drizzle SQLite migration directory. Neon uses Drizzle Kit's PostgreSQL migrator.

## Fresh development databases

Fresh migration commands are destructive and intended only for isolated development databases:

```sh
bun run db:migrate:fresh:d1
NODE_ENV=development DATABASE_URL="postgresql://..." bun run db:migrate:fresh:neon
```

The D1 command resets Wrangler's local database only. It does not support remote reset. The Neon command requires `NODE_ENV=development` and a valid Neon PostgreSQL URL, then drops and recreates the `public` and `drizzle` schemas. A production URL combined with `NODE_ENV=development` will pass the guard, so independently verify the database branch before running it. Both commands reapply the complete Drizzle migration chain and run the system seed; neither creates the optional development login.

## D1 snapshot import to Neon

`scripts/migrate-d1-to-neon.ts` reads the PostgreSQL Drizzle migration chain to create an empty target schema inside the import transaction. It does not depend on a separate Neon bootstrap SQL directory. It validates the D1 snapshot version, imports rows, and checks row counts before commit.

## Commands

```sh
bun run db:check
bun run db:generate:d1
bun run db:generate:neon
bun run db:studio:d1
bun run db:studio:neon
bun run db:migrate:d1
bun run db:migrate:neon
bun run db:adopt:d1
bun run db:adopt:d1:remote
bun run db:adopt:neon
bun run db:migrate:fresh:d1
bun run db:migrate:fresh:neon
```

## Seed policy

Apply the schema migrations before running a seed command. The system seed creates the required notification recipient without resetting existing preferences. The optional development seed creates a fixture admin account and must only be used in isolated development databases.

See `scripts/seed.ts` for the available D1 and Neon seed commands.

## Verification

Cross-dialect regression tests run against Bun SQLite and PGlite PostgreSQL. They validate the same Drizzle migration chains, including custom quota-alias invariants, as well as runtime query behavior. These tests are not substitutes for a live D1/Neon deployment smoke test.
