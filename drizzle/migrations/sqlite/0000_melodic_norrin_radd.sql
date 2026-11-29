CREATE TABLE `activity` (
	`id` text PRIMARY KEY NOT NULL,
	`connection_id` text NOT NULL,
	`action` text NOT NULL,
	`object_key` text,
	`detail` text,
	`created_at` text NOT NULL,
	`actor_id` text DEFAULT 'admin' NOT NULL,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `activity_connection` ON `activity` (`connection_id`,"created_at" DESC);--> statement-breakpoint
CREATE TABLE `bucket_metrics` (
	`connection_id` text PRIMARY KEY NOT NULL,
	`object_count` integer DEFAULT 0 NOT NULL,
	`storage_bytes` integer DEFAULT 0 NOT NULL,
	`cursor` text,
	`scanning` integer DEFAULT false NOT NULL,
	`scan_count` integer DEFAULT 0 NOT NULL,
	`scan_bytes` integer DEFAULT 0 NOT NULL,
	`scan_started_at` text,
	`updated_at` text,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `connections` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`account_id` text NOT NULL,
	`bucket` text NOT NULL,
	`jurisdiction` text DEFAULT '' NOT NULL,
	`access_key_cipher` text NOT NULL,
	`secret_key_cipher` text NOT NULL,
	`created_at` text NOT NULL,
	`max_file_bytes` integer DEFAULT 0 NOT NULL,
	`capacity_warning_bytes` integer DEFAULT 0 NOT NULL,
	`quota_bytes` integer DEFAULT 0 NOT NULL,
	`quota_objects` integer DEFAULT 0 NOT NULL,
	`quota_daily_writes` integer DEFAULT 0 NOT NULL,
	`team_id` text,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "connections_quota_bytes_check" CHECK("connections"."quota_bytes" >= 0),
	CONSTRAINT "connections_quota_objects_check" CHECK("connections"."quota_objects" >= 0),
	CONSTRAINT "connections_quota_daily_writes_check" CHECK("connections"."quota_daily_writes" >= 0)
);
--> statement-breakpoint
CREATE INDEX `connections_team` ON `connections` (`team_id`);--> statement-breakpoint
CREATE INDEX `connections_physical_bucket` ON `connections` (lower("account_id"),`jurisdiction`,`bucket`);--> statement-breakpoint
CREATE TABLE `upload_parts` (
	`upload_id` text NOT NULL,
	`part_number` integer NOT NULL,
	`sha256` text NOT NULL,
	`etag` text NOT NULL,
	`size_bytes` integer NOT NULL,
	PRIMARY KEY(`upload_id`, `part_number`),
	FOREIGN KEY (`upload_id`) REFERENCES `upload_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `upload_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`connection_id` text NOT NULL,
	`object_key` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`part_size` integer NOT NULL,
	`created_at` text NOT NULL,
	`status` text DEFAULT 'uploading' NOT NULL,
	`source` text DEFAULT 'app' NOT NULL,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `upload_sessions_connection` ON `upload_sessions` (`connection_id`,`status`);--> statement-breakpoint
CREATE TABLE `login_attempts` (
	`identity` text NOT NULL,
	`window_start` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`identity`, `window_start`)
);
--> statement-breakpoint
CREATE TABLE `s3_keys` (
	`access_key_id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`connection_id` text NOT NULL,
	`name` text NOT NULL,
	`permission` text NOT NULL,
	`secret_cipher` text NOT NULL,
	`created_at` text NOT NULL,
	`revoked` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "s3_keys_permission_check" CHECK("s3_keys"."permission" IN ('read', 'write'))
);
--> statement-breakpoint
CREATE INDEX `s3_keys_connection` ON `s3_keys` (`connection_id`,`owner_id`);--> statement-breakpoint
CREATE TABLE `team_member_access` (
	`team_id` text NOT NULL,
	`user_id` text NOT NULL,
	`connection_id` text NOT NULL,
	`permission` text NOT NULL,
	PRIMARY KEY(`team_id`, `user_id`, `connection_id`),
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "team_member_access_permission_check" CHECK("team_member_access"."permission" IN ('read', 'write'))
);
--> statement-breakpoint
CREATE INDEX `team_member_access_connection` ON `team_member_access` (`connection_id`);--> statement-breakpoint
CREATE INDEX `team_member_access_user` ON `team_member_access` (`user_id`);--> statement-breakpoint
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
--> statement-breakpoint
CREATE INDEX `team_members_user` ON `team_members` (`user_id`);--> statement-breakpoint
CREATE TABLE `teams` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`personal` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`routing_method` text DEFAULT 'round-robin' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `teams_personal` ON `teams` (`personal`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`password_hash` text NOT NULL,
	`password_salt` text NOT NULL,
	`disabled` integer DEFAULT false NOT NULL,
	`session_version` integer DEFAULT 1 NOT NULL,
	`must_change_password` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`role` text DEFAULT 'member' NOT NULL,
	`google_sub` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_casefold` ON `users` (lower("email"));--> statement-breakpoint
CREATE UNIQUE INDEX `users_google_sub` ON `users` (`google_sub`);--> statement-breakpoint
CREATE TABLE `quota_daily` (
	`connection_id` text NOT NULL,
	`day` text NOT NULL,
	`writes` integer NOT NULL,
	PRIMARY KEY(`connection_id`, `day`),
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "quota_daily_writes_check" CHECK("quota_daily"."writes" >= 0)
);
--> statement-breakpoint
CREATE TABLE `quota_inventory` (
	`connection_id` text NOT NULL,
	`generation` text NOT NULL,
	`object_key` text NOT NULL,
	`bytes` integer NOT NULL,
	PRIMARY KEY(`connection_id`, `generation`, `object_key`),
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "quota_inventory_bytes_check" CHECK("quota_inventory"."bytes" >= 0)
);
--> statement-breakpoint
CREATE TABLE `quota_reservations` (
	`id` text PRIMARY KEY NOT NULL,
	`connection_id` text NOT NULL,
	`object_key` text NOT NULL,
	`bytes` integer NOT NULL,
	`objects` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "quota_reservations_bytes_check" CHECK("quota_reservations"."bytes" >= 0),
	CONSTRAINT "quota_reservations_objects_check" CHECK("quota_reservations"."objects" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quota_reservations_connection_object` ON `quota_reservations` (`connection_id`,`object_key`);--> statement-breakpoint
CREATE INDEX `quota_reservations_bucket` ON `quota_reservations` (`connection_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `quota_state` (
	`connection_id` text PRIMARY KEY NOT NULL,
	`generation` text,
	`scan_id` text,
	`cursor` text,
	`dirty` integer DEFAULT false NOT NULL,
	`bytes` integer DEFAULT 0 NOT NULL,
	`objects` integer DEFAULT 0 NOT NULL,
	`reconciled_at` text,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "quota_state_dirty_check" CHECK("quota_state"."dirty" IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE `administrative_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`subject` text NOT NULL,
	`detail` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `administrative_audit_time` ON `administrative_audit` ("created_at" DESC,"id" DESC);--> statement-breakpoint
CREATE TABLE `notification_recipients` (
	`user_id` text PRIMARY KEY NOT NULL,
	`capacity` integer NOT NULL,
	`failure` integer NOT NULL,
	CONSTRAINT "notification_recipients_capacity_check" CHECK("notification_recipients"."capacity" IN (0, 1)),
	CONSTRAINT "notification_recipients_failure_check" CHECK("notification_recipients"."failure" IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`connection_id` text NOT NULL,
	`kind` text NOT NULL,
	`event_key` text NOT NULL,
	`created_at` text NOT NULL,
	`read_at` text,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "notifications_kind_check" CHECK("notifications"."kind" IN ('capacity', 'failure'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_user_connection_kind_event` ON `notifications` (`user_id`,`connection_id`,`kind`,`event_key`);--> statement-breakpoint
CREATE INDEX `notifications_user_time` ON `notifications` (`user_id`,"created_at" DESC);--> statement-breakpoint
CREATE TABLE `webhook_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`connection_id` text NOT NULL,
	`kind` text NOT NULL,
	`event_key` text NOT NULL,
	`created_at` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` text NOT NULL,
	`lease` text,
	`lease_until` text,
	`sent_at` text,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "webhook_outbox_kind_check" CHECK("webhook_outbox"."kind" IN ('capacity', 'failure'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `webhook_outbox_connection_kind_event` ON `webhook_outbox` (`connection_id`,`kind`,`event_key`);--> statement-breakpoint
CREATE INDEX `webhook_outbox_pending` ON `webhook_outbox` (`sent_at`,`next_attempt_at`,`lease_until`);--> statement-breakpoint
CREATE TABLE `bucket_policy_locks` (
	`account_id` text NOT NULL,
	`jurisdiction` text NOT NULL,
	`bucket` text NOT NULL,
	`policy` text NOT NULL,
	`owner` text NOT NULL,
	`expires_at` text NOT NULL,
	PRIMARY KEY(`account_id`, `jurisdiction`, `bucket`, `policy`)
);
--> statement-breakpoint
CREATE TABLE `storage_pool_candidates` (
	`pool_id` text NOT NULL,
	`connection_id` text NOT NULL,
	`object_key` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`etag` text NOT NULL,
	`modified_at` text NOT NULL,
	PRIMARY KEY(`pool_id`, `object_key`, `connection_id`),
	FOREIGN KEY (`pool_id`,`connection_id`) REFERENCES `storage_pool_members`(`pool_id`,`connection_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "storage_pool_candidates_size_check" CHECK("storage_pool_candidates"."size_bytes" >= 0)
);
--> statement-breakpoint
CREATE TABLE `storage_pool_keys` (
	`access_key_id` text PRIMARY KEY NOT NULL,
	`pool_id` text NOT NULL,
	`permission` text NOT NULL,
	`secret_cipher` text NOT NULL,
	`created_at` text NOT NULL,
	`owner_id` text,
	`name` text DEFAULT '' NOT NULL,
	`revoked` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`pool_id`) REFERENCES `storage_pools`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "storage_pool_keys_permission_check" CHECK("storage_pool_keys"."permission" IN ('read', 'write'))
);
--> statement-breakpoint
CREATE TABLE `storage_pool_members` (
	`pool_id` text NOT NULL,
	`connection_id` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`pool_id`, `connection_id`),
	FOREIGN KEY (`pool_id`) REFERENCES `storage_pools`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `storage_pool_members_position` ON `storage_pool_members` (`pool_id`,`position`);--> statement-breakpoint
CREATE TABLE `storage_pool_objects` (
	`pool_id` text NOT NULL,
	`object_key` text NOT NULL,
	`connection_id` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`etag` text DEFAULT '' NOT NULL,
	`modified_at` text NOT NULL,
	`upload_id` text,
	`state` text NOT NULL,
	PRIMARY KEY(`pool_id`, `object_key`),
	FOREIGN KEY (`pool_id`,`connection_id`) REFERENCES `storage_pool_members`(`pool_id`,`connection_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "storage_pool_objects_size_check" CHECK("storage_pool_objects"."size_bytes" >= 0),
	CONSTRAINT "storage_pool_objects_state_check" CHECK("storage_pool_objects"."state" IN ('pending', 'ready', 'deleting', 'finalizing', 'deleted'))
);
--> statement-breakpoint
CREATE INDEX `storage_pool_objects_member` ON `storage_pool_objects` (`pool_id`,`connection_id`);--> statement-breakpoint
CREATE TABLE `storage_pool_scans` (
	`pool_id` text NOT NULL,
	`connection_id` text NOT NULL,
	`scan_id` text NOT NULL,
	`cursor` text DEFAULT '' NOT NULL,
	`done` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`pool_id`, `connection_id`),
	FOREIGN KEY (`pool_id`,`connection_id`) REFERENCES `storage_pool_members`(`pool_id`,`connection_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `storage_pools` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`method` text NOT NULL,
	`placement_cursor` integer DEFAULT 0 NOT NULL,
	`team_id` text,
	CONSTRAINT "storage_pools_method_check" CHECK("storage_pools"."method" IN ('priority', 'round-robin', 'free-space'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `storage_pools_name_unique` ON `storage_pools` (`name`);--> statement-breakpoint
CREATE INDEX `storage_pools_team` ON `storage_pools` (`team_id`);