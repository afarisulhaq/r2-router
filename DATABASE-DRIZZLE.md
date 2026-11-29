# Database migration status

## Runtime architecture

All application database reads and writes go through Drizzle ORM. The runtime factory in `src/lib/server/db/index.ts` selects:

- Cloudflare D1 through `drizzle-orm/d1` and `src/lib/server/db/schema/sqlite/index.ts` when the `DB` binding is configured.
- Neon PostgreSQL through `drizzle-orm/neon-http` and `src/lib/server/db/schema/postgres/index.ts` when `DATABASE_URL` is configured.

`src/lib/server/security.ts` exposes the selected Drizzle database and schema to route handlers. No runtime module imports a D1-shaped SQL compatibility adapter, calls `.prepare()`, or issues raw driver queries. The D1 binding type in `src/app.d.ts` and the `drizzle-orm/d1` driver are intentional: they are the Cloudflare D1 transport, not a compatibility layer. `db.batch()` calls in application code are Drizzle's batch API and provide the dialect-specific atomic batch/transaction behavior.

The old Neon-as-D1 runtime adapter (`src/lib/server/neon-db.ts`) has been removed. `tests/d1-adapter.ts` remains isolated to legacy behavioral tests that still express fixtures using the old D1 statement interface; it is not imported by runtime code. New cross-dialect regression tests use Drizzle directly. The unused Neon client adapter has been removed from that test helper.

Offline maintenance scripts that inspect or transform SQLite snapshots may use `bun:sqlite`; these are not application runtime database paths. They include the D1-to-Neon snapshot importer and encryption-key rotation utility.

## Schema and generated Drizzle migrations

- SQLite/D1 schema: `src/lib/server/db/schema/sqlite/index.ts`
- PostgreSQL/Neon schema: `src/lib/server/db/schema/postgres/index.ts`
- SQLite generated migrations: `drizzle/migrations/sqlite/`
- PostgreSQL generated migrations: `drizzle/migrations/postgres/`
- SQLite Drizzle Kit config: `drizzle.config.ts`
- PostgreSQL Drizzle Kit config: `drizzle.postgres.config.ts`
- Remote D1 Studio config: `drizzle.d1-studio.config.ts`

Both schema definitions describe the same 26 application tables. PostgreSQL flag columns intentionally use `INTEGER` where the established schema uses 0/1 flags. PostgreSQL byte counters use `BIGINT` decoded as JavaScript `number`; values must remain within `Number.MAX_SAFE_INTEGER` until application arithmetic is migrated to `bigint`.

## Existing SQL migration history — retain it

The SQL files in the following directories are not disposable compatibility files:

- `migrations/*.sql` is the ordered Cloudflare D1 migration history configured by `wrangler.jsonc` (`migrations_dir: "migrations"`). Wrangler tracks which files have been applied to each D1 database. Removing or rewriting these files can break existing deployments and fresh D1 setup.
- `migrations/neon/*.sql` is the established PostgreSQL bootstrap schema used by the documented fresh-Neon setup and by `scripts/migrate-d1-to-neon.ts` to create the target schema before importing a D1 snapshot. The importer reads this directory directly. Removing these files would break that supported migration path.
- `drizzle/migrations/sqlite/*.sql` and `drizzle/migrations/postgres/*.sql` are the Drizzle baseline and follow-up migration chains used by cross-dialect regression fixtures and future controlled cutover work. Both dialect chains include explicit follow-up migrations for the quota-alias invariant; do not remove them.

The legacy SQL chains and generated Drizzle chains serve different deployment stages. Their overlapping DDL does not make the old histories safe to delete. In particular, SQLite quota-alias triggers and PostgreSQL `check_quota_alias()` function/trigger are custom SQL invariants. Keep them represented in the appropriate migration chain.

**Do not apply the generated `drizzle/migrations/*/0000_*.sql` baseline to an existing database.** It describes a fresh schema and is not a baseline marker for an existing D1 or Neon database. A production cutover requires a verified baseline/ledger strategy, schema and data comparison against real database snapshots, and a tested rollback plan. No production database was accessed or modified as part of this repository audit, so deployment ledger state cannot be inferred from source control alone.

## Commands

```sh
bun run db:check
bun run db:generate:d1
bun run db:generate:neon
bun run db:studio:d1
bun run db:studio:neon
bun run db:migrate:d1
bun run db:migrate:fresh:d1
bun run db:migrate:fresh:neon
bun run db:migrate:neon
```

`db:migrate:d1` applies the Wrangler migration history in `migrations/`; `db:migrate:neon` invokes Drizzle Kit and must only be used against a database with a deliberately prepared Drizzle migration baseline. The generated `0000` migration is for a fresh database and must not be run against an existing database. The PostgreSQL migration chain also includes `0001_quota_alias_guard.sql`, which restores the quota-alias invariant from the established Neon bootstrap history. `db:studio:d1` requires `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`, and `CLOUDFLARE_D1_TOKEN`; `db:studio:neon` requires `DATABASE_URL` from `.env` or the process environment.

### Fresh migration (destructive; development only)

`db:migrate:fresh` resets a database, reapplies its canonical migration chain, and runs the system seed. It does not create the optional development login.

```sh
# D1: targets Wrangler local state only; remote is not supported
bun run db:migrate:fresh:d1

# Neon: requires development mode
NODE_ENV=development
DATABASE_URL="postgresql://..."
bun run db:migrate:fresh:neon
```

The Neon command refuses to run unless `NODE_ENV=development` and `DATABASE_URL` is a valid PostgreSQL URL pointing to a Neon endpoint. There is no hostname allowlist: `NODE_ENV` identifies the application mode, not the database branch. You must independently verify that `DATABASE_URL` points to a development database before running this destructive command. A production URL combined with `NODE_ENV=development` will pass these guards. The operation drops and recreates the PostgreSQL `public` schema and removes Drizzle’s `drizzle` schema (including `__drizzle_migrations`) so the baseline is actually reapplied. This permanently deletes every object and row in those two schemas. Other schemas are not targeted.

The D1 command accepts no additional flags and always invokes Wrangler with `--local`. It removes the local D1 tables and triggers in foreign-key-safe order, including Wrangler's migration ledger, then applies all files in `migrations/`. It cannot reset D1 remote. To reset a remote database, use a separately reviewed operational procedure; there is intentionally no fresh command for it.

Neither command runs the development fixture account seed. Run a development seed separately only after verifying the target again. Do not use either fresh command against production or any database containing data that must be retained.

## Initial data and seed policy

The schema contains 24 tables, but only one table currently requires a system bootstrap row:

| Table | Initial data policy | Reason |
| --- | --- | --- |
| `notification_recipients` | System seed inserts `admin` with capacity/failure notifications enabled | Notification fan-out needs an explicit recipient row |
| `users` | Development seed only, using the hardcoded development fixture account | Admin authentication uses the hardcoded seeded admin account in `scripts/seed.ts`; change its password after the first login |
| `connections`, `storage_pools`, `storage_pool_members`, `storage_pool_keys` | Created through application setup | These contain user-specific R2 credentials, topology, and access keys |
| `bucket_metrics`, `quota_state`, `quota_inventory`, `quota_daily`, `quota_reservations` | Created or populated by runtime workflows | Metrics and quota state depend on real bucket scans and object activity |
| `upload_sessions`, `upload_parts`, `storage_pool_objects`, `storage_pool_scans`, `storage_pool_candidates`, `webhook_outbox` | Runtime-generated only | These represent in-flight uploads, inventory, and delivery state; fake rows would corrupt operational behavior |
| `teams`, `team_members`, `team_bucket_access`, `s3_keys`, `login_attempts` | Created by authentication and access-management workflows (every user gets a personal team on creation) | These require actual users, teams, grants, credentials, or login attempts |
| `activity`, `administrative_audit`, `notifications` | Runtime-generated only | These are event/history records and must not be fabricated during bootstrap |
| `bucket_policy_locks` | Runtime-generated only | Locks are transient coordination state and must never be pre-seeded |

The legacy D1 and Neon bootstrap SQL inserted the `admin` notification recipient, but the generated Drizzle baseline intentionally contains DDL only. The system seeder therefore ensures this row exists on fresh Drizzle-created databases too. It uses `ON CONFLICT DO NOTHING`, so it never resets notification preferences that an administrator has changed.

The `users` table carries a `role` column (`admin` or `member`, default `member`, validated in the application rather than by a database CHECK so the change stays a plain `ALTER TABLE ADD COLUMN` on D1) and a nullable, unique `google_sub` column holding the Google account ID linked on first Google login. Accounts that only sign in with Google store an empty `password_hash`/`password_salt`; an empty hash never matches a password login. Existing rows become `member` on migration.

Development seeding is opt-in and creates one `users` fixture account whose name, email, and password are hardcoded in `scripts/seed.ts`. The password is hashed with the same PBKDF2 implementation used by the application. Existing users are never updated or re-enabled by the seeder. The fixture account is created with the `admin` role (the seeder defaults to `member` when no role is given), and re-seeding never changes the role of an existing account. This account is for isolated development databases only; never run a development seed against production because its fixture credentials are stored in source control.

### Seed commands

```sh
# System bootstrap, local D1 (Wrangler local database)
bun run db:seed:system:d1

# System bootstrap, remote D1
bun run db:seed:system:d1:remote

# System bootstrap, Neon (DATABASE_URL loaded automatically from .env by Bun)
bun run db:seed:system:neon

# Optional development fixture account (isolated development databases only)
bun run db:seed:dev:d1
bun run db:seed:dev:d1:remote
bun run db:seed:dev:neon

# Cross-dialect regression tests
bun run test:db:seed
```

Apply the relevant schema migrations before running any seed command; the seeder does not create or modify tables. D1 commands use the Drizzle SQLite dialect and execute the generated parameterized statements through Wrangler's D1 command interface. The D1 target is the `r2-hub` database configured in `wrangler.jsonc`; the `:remote` commands explicitly target the remote database, while commands without that suffix use Wrangler's local database. Neon commands use the PostgreSQL Drizzle driver. The development account fixture is defined in `scripts/seed.ts`; the development command creates it only in the explicitly selected target database.

## Verification

Cross-dialect regression tests run against in-memory Bun SQLite and PGlite PostgreSQL. They cover connection management, object operations/copy, quota and key flows, connection metrics and multipart lifecycle, users/sessions, notifications/webhooks, S3 auth/gateway, and storage pools. These tests validate both Drizzle dialect paths but are not substitutes for a live D1/Neon deployment smoke test.
