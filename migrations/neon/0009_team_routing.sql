-- Routing pool per tim: algoritma di teams, pool otomatis "semua akun" (storage_pools.team_id), dan key pool bernama/berpemilik.
ALTER TABLE "storage_pool_keys" ADD COLUMN "owner_id" text;
ALTER TABLE "storage_pool_keys" ADD COLUMN "name" text DEFAULT '' NOT NULL;
ALTER TABLE "storage_pool_keys" ADD COLUMN "revoked" integer DEFAULT 0 NOT NULL;
ALTER TABLE "storage_pools" ADD COLUMN "team_id" text;
ALTER TABLE "teams" ADD COLUMN "routing_method" text DEFAULT 'round-robin' NOT NULL;
CREATE UNIQUE INDEX "storage_pools_team" ON "storage_pools" USING btree ("team_id");