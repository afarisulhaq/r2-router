-- Tim: setiap pengguna mendapat tim pribadi; izin bucket pindah dari per-pengguna (bucket_access)
-- ke per-tim (team_bucket_access). Pemilik tim dapat mengundang pengguna lain.
CREATE TABLE `teams` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`personal` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL
);

CREATE INDEX `teams_personal` ON `teams` (`personal`);
CREATE TABLE `team_members` (
	`team_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text DEFAULT 'member' NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`team_id`, `user_id`),
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "team_members_role_check" CHECK("team_members"."role" IN ('owner', 'member'))
);

CREATE INDEX `team_members_user` ON `team_members` (`user_id`);
CREATE TABLE `team_bucket_access` (
	`team_id` text NOT NULL,
	`connection_id` text NOT NULL,
	`permission` text NOT NULL,
	PRIMARY KEY(`team_id`, `connection_id`),
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "team_bucket_access_permission_check" CHECK("team_bucket_access"."permission" IN ('read', 'write'))
);

CREATE INDEX `team_bucket_access_connection` ON `team_bucket_access` (`connection_id`);
-- Setiap pengguna yang sudah ada mendapat tim pribadi (id 'team-<user id>') dan menjadi owner-nya.
INSERT INTO `teams` (`id`, `name`, `personal`, `created_at`)
SELECT 'team-' || `id`, `name` || '''s team', 1, `created_at` FROM `users`;
INSERT INTO `team_members` (`team_id`, `user_id`, `role`, `created_at`)
SELECT 'team-' || `id`, `id`, 'owner', `created_at` FROM `users`;
-- bucket_access (per pengguna) menjadi team_bucket_access (per tim): izin lama pindah ke tim pribadi pemiliknya.
INSERT INTO `team_bucket_access` (`team_id`, `connection_id`, `permission`)
SELECT 'team-' || `user_id`, `connection_id`, `permission` FROM `bucket_access`;
DROP TABLE `bucket_access`;
