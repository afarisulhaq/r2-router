-- Routing pool per tim: algoritma di teams, pool otomatis "semua akun" (storage_pools.team_id), dan key pool bernama/berpemilik.
ALTER TABLE `storage_pool_keys` ADD `owner_id` text;
ALTER TABLE `storage_pool_keys` ADD `name` text DEFAULT '' NOT NULL;
ALTER TABLE `storage_pool_keys` ADD `revoked` integer DEFAULT false NOT NULL;
ALTER TABLE `storage_pools` ADD `team_id` text;
CREATE UNIQUE INDEX `storage_pools_team` ON `storage_pools` (`team_id`);
ALTER TABLE `teams` ADD `routing_method` text DEFAULT 'round-robin' NOT NULL;