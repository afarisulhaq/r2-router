CREATE TABLE "activity" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"action" text NOT NULL,
	"object_key" text,
	"detail" text,
	"created_at" text NOT NULL,
	"actor_id" text DEFAULT 'admin' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bucket_metrics" (
	"connection_id" text PRIMARY KEY NOT NULL,
	"object_count" integer DEFAULT 0 NOT NULL,
	"storage_bytes" bigint DEFAULT 0 NOT NULL,
	"cursor" text,
	"scanning" integer DEFAULT 0 NOT NULL,
	"scan_count" integer DEFAULT 0 NOT NULL,
	"scan_bytes" bigint DEFAULT 0 NOT NULL,
	"scan_started_at" text,
	"updated_at" text
);
--> statement-breakpoint
CREATE TABLE "connections" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"account_id" text NOT NULL,
	"bucket" text NOT NULL,
	"jurisdiction" text DEFAULT '' NOT NULL,
	"access_key_cipher" text NOT NULL,
	"secret_key_cipher" text NOT NULL,
	"created_at" text NOT NULL,
	"max_file_bytes" bigint DEFAULT 0 NOT NULL,
	"capacity_warning_bytes" bigint DEFAULT 0 NOT NULL,
	"quota_bytes" bigint DEFAULT 0 NOT NULL,
	"quota_objects" integer DEFAULT 0 NOT NULL,
	"quota_daily_writes" integer DEFAULT 0 NOT NULL,
	"team_id" text,
	CONSTRAINT "connections_quota_bytes_check" CHECK ("connections"."quota_bytes" >= 0),
	CONSTRAINT "connections_quota_objects_check" CHECK ("connections"."quota_objects" >= 0),
	CONSTRAINT "connections_quota_daily_writes_check" CHECK ("connections"."quota_daily_writes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "upload_parts" (
	"upload_id" text NOT NULL,
	"part_number" integer NOT NULL,
	"sha256" text NOT NULL,
	"etag" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	CONSTRAINT "upload_parts_upload_id_part_number_pk" PRIMARY KEY("upload_id","part_number")
);
--> statement-breakpoint
CREATE TABLE "upload_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"object_key" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"part_size" integer NOT NULL,
	"created_at" text NOT NULL,
	"status" text DEFAULT 'uploading' NOT NULL,
	"source" text DEFAULT 'app' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "login_attempts" (
	"identity" text NOT NULL,
	"window_start" bigint NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "login_attempts_identity_window_start_pk" PRIMARY KEY("identity","window_start")
);
--> statement-breakpoint
CREATE TABLE "s3_keys" (
	"access_key_id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"name" text NOT NULL,
	"permission" text NOT NULL,
	"secret_cipher" text NOT NULL,
	"created_at" text NOT NULL,
	"revoked" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "s3_keys_permission_check" CHECK ("s3_keys"."permission" IN ('read', 'write'))
);
--> statement-breakpoint
CREATE TABLE "team_member_access" (
	"team_id" text NOT NULL,
	"user_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"permission" text NOT NULL,
	CONSTRAINT "team_member_access_team_id_user_id_connection_id_pk" PRIMARY KEY("team_id","user_id","connection_id"),
	CONSTRAINT "team_member_access_permission_check" CHECK ("team_member_access"."permission" IN ('read', 'write'))
);
--> statement-breakpoint
CREATE TABLE "team_members" (
	"team_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "team_members_team_id_user_id_pk" PRIMARY KEY("team_id","user_id"),
	CONSTRAINT "team_members_role_check" CHECK ("team_members"."role" IN ('owner', 'member'))
);
--> statement-breakpoint
CREATE TABLE "teams" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"personal" integer DEFAULT 0 NOT NULL,
	"created_at" text NOT NULL,
	"routing_method" text DEFAULT 'round-robin' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"password_salt" text NOT NULL,
	"disabled" integer DEFAULT 0 NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"must_change_password" integer DEFAULT 0 NOT NULL,
	"created_at" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"google_sub" text,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "quota_daily" (
	"connection_id" text NOT NULL,
	"day" text NOT NULL,
	"writes" integer NOT NULL,
	CONSTRAINT "quota_daily_connection_id_day_pk" PRIMARY KEY("connection_id","day"),
	CONSTRAINT "quota_daily_writes_check" CHECK ("quota_daily"."writes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "quota_inventory" (
	"connection_id" text NOT NULL,
	"generation" text NOT NULL,
	"object_key" text NOT NULL,
	"bytes" bigint NOT NULL,
	CONSTRAINT "quota_inventory_connection_id_generation_object_key_pk" PRIMARY KEY("connection_id","generation","object_key"),
	CONSTRAINT "quota_inventory_bytes_check" CHECK ("quota_inventory"."bytes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "quota_reservations" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"object_key" text NOT NULL,
	"bytes" bigint NOT NULL,
	"objects" integer NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "quota_reservations_bytes_check" CHECK ("quota_reservations"."bytes" >= 0),
	CONSTRAINT "quota_reservations_objects_check" CHECK ("quota_reservations"."objects" IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE "quota_state" (
	"connection_id" text PRIMARY KEY NOT NULL,
	"generation" text,
	"scan_id" text,
	"cursor" text,
	"dirty" integer DEFAULT 0 NOT NULL,
	"bytes" bigint DEFAULT 0 NOT NULL,
	"objects" integer DEFAULT 0 NOT NULL,
	"reconciled_at" text,
	CONSTRAINT "quota_state_dirty_check" CHECK ("quota_state"."dirty" IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE "administrative_audit" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_id" text NOT NULL,
	"action" text NOT NULL,
	"subject" text NOT NULL,
	"detail" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_recipients" (
	"user_id" text PRIMARY KEY NOT NULL,
	"capacity" integer NOT NULL,
	"failure" integer NOT NULL,
	CONSTRAINT "notification_recipients_capacity_check" CHECK ("notification_recipients"."capacity" IN (0, 1)),
	CONSTRAINT "notification_recipients_failure_check" CHECK ("notification_recipients"."failure" IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"kind" text NOT NULL,
	"event_key" text NOT NULL,
	"created_at" text NOT NULL,
	"read_at" text,
	CONSTRAINT "notifications_kind_check" CHECK ("notifications"."kind" IN ('capacity', 'failure'))
);
--> statement-breakpoint
CREATE TABLE "webhook_outbox" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"kind" text NOT NULL,
	"event_key" text NOT NULL,
	"created_at" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" text NOT NULL,
	"lease" text,
	"lease_until" text,
	"sent_at" text,
	CONSTRAINT "webhook_outbox_kind_check" CHECK ("webhook_outbox"."kind" IN ('capacity', 'failure'))
);
--> statement-breakpoint
CREATE TABLE "bucket_policy_locks" (
	"account_id" text NOT NULL,
	"jurisdiction" text NOT NULL,
	"bucket" text NOT NULL,
	"policy" text NOT NULL,
	"owner" text NOT NULL,
	"expires_at" text NOT NULL,
	CONSTRAINT "bucket_policy_locks_account_id_jurisdiction_bucket_policy_pk" PRIMARY KEY("account_id","jurisdiction","bucket","policy")
);
--> statement-breakpoint
CREATE TABLE "storage_pool_candidates" (
	"pool_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"object_key" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"etag" text NOT NULL,
	"modified_at" text NOT NULL,
	CONSTRAINT "storage_pool_candidates_pool_id_object_key_connection_id_pk" PRIMARY KEY("pool_id","object_key","connection_id"),
	CONSTRAINT "storage_pool_candidates_size_check" CHECK ("storage_pool_candidates"."size_bytes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "storage_pool_keys" (
	"access_key_id" text PRIMARY KEY NOT NULL,
	"pool_id" text NOT NULL,
	"permission" text NOT NULL,
	"secret_cipher" text NOT NULL,
	"created_at" text NOT NULL,
	"owner_id" text,
	"name" text DEFAULT '' NOT NULL,
	"revoked" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "storage_pool_keys_permission_check" CHECK ("storage_pool_keys"."permission" IN ('read', 'write'))
);
--> statement-breakpoint
CREATE TABLE "storage_pool_members" (
	"pool_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "storage_pool_members_pool_id_connection_id_pk" PRIMARY KEY("pool_id","connection_id")
);
--> statement-breakpoint
CREATE TABLE "storage_pool_objects" (
	"pool_id" text NOT NULL,
	"object_key" text NOT NULL,
	"connection_id" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"etag" text DEFAULT '' NOT NULL,
	"modified_at" text NOT NULL,
	"upload_id" text,
	"state" text NOT NULL,
	CONSTRAINT "storage_pool_objects_pool_id_object_key_pk" PRIMARY KEY("pool_id","object_key"),
	CONSTRAINT "storage_pool_objects_size_check" CHECK ("storage_pool_objects"."size_bytes" >= 0),
	CONSTRAINT "storage_pool_objects_state_check" CHECK ("storage_pool_objects"."state" IN ('pending', 'ready', 'deleting', 'finalizing', 'deleted'))
);
--> statement-breakpoint
CREATE TABLE "storage_pool_scans" (
	"pool_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"scan_id" text NOT NULL,
	"cursor" text DEFAULT '' NOT NULL,
	"done" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "storage_pool_scans_pool_id_connection_id_pk" PRIMARY KEY("pool_id","connection_id")
);
--> statement-breakpoint
CREATE TABLE "storage_pools" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"method" text NOT NULL,
	"placement_cursor" integer DEFAULT 0 NOT NULL,
	"team_id" text,
	CONSTRAINT "storage_pools_name_unique" UNIQUE("name"),
	CONSTRAINT "storage_pools_method_check" CHECK ("storage_pools"."method" IN ('priority', 'round-robin', 'free-space'))
);
--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bucket_metrics" ADD CONSTRAINT "bucket_metrics_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_parts" ADD CONSTRAINT "upload_parts_upload_id_upload_sessions_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."upload_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "s3_keys" ADD CONSTRAINT "s3_keys_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_member_access" ADD CONSTRAINT "team_member_access_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_member_access" ADD CONSTRAINT "team_member_access_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_member_access" ADD CONSTRAINT "team_member_access_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quota_daily" ADD CONSTRAINT "quota_daily_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quota_inventory" ADD CONSTRAINT "quota_inventory_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quota_reservations" ADD CONSTRAINT "quota_reservations_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quota_state" ADD CONSTRAINT "quota_state_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_outbox" ADD CONSTRAINT "webhook_outbox_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_pool_candidates" ADD CONSTRAINT "storage_pool_candidates_pool_id_connection_id_storage_pool_members_pool_id_connection_id_fk" FOREIGN KEY ("pool_id","connection_id") REFERENCES "public"."storage_pool_members"("pool_id","connection_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_pool_keys" ADD CONSTRAINT "storage_pool_keys_pool_id_storage_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "public"."storage_pools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_pool_members" ADD CONSTRAINT "storage_pool_members_pool_id_storage_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "public"."storage_pools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_pool_members" ADD CONSTRAINT "storage_pool_members_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_pool_objects" ADD CONSTRAINT "storage_pool_objects_pool_id_connection_id_storage_pool_members_pool_id_connection_id_fk" FOREIGN KEY ("pool_id","connection_id") REFERENCES "public"."storage_pool_members"("pool_id","connection_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_pool_scans" ADD CONSTRAINT "storage_pool_scans_pool_id_connection_id_storage_pool_members_pool_id_connection_id_fk" FOREIGN KEY ("pool_id","connection_id") REFERENCES "public"."storage_pool_members"("pool_id","connection_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_connection" ON "activity" USING btree ("connection_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "connections_team" ON "connections" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "connections_physical_bucket" ON "connections" USING btree (lower("account_id"),"jurisdiction","bucket");--> statement-breakpoint
CREATE INDEX "upload_sessions_connection" ON "upload_sessions" USING btree ("connection_id","status");--> statement-breakpoint
CREATE INDEX "s3_keys_connection" ON "s3_keys" USING btree ("connection_id","owner_id");--> statement-breakpoint
CREATE INDEX "team_member_access_connection" ON "team_member_access" USING btree ("connection_id");--> statement-breakpoint
CREATE INDEX "team_member_access_user" ON "team_member_access" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "team_members_user" ON "team_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "teams_personal" ON "teams" USING btree ("personal");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_casefold" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE UNIQUE INDEX "users_google_sub" ON "users" USING btree ("google_sub");--> statement-breakpoint
CREATE UNIQUE INDEX "quota_reservations_connection_object" ON "quota_reservations" USING btree ("connection_id","object_key");--> statement-breakpoint
CREATE INDEX "quota_reservations_bucket" ON "quota_reservations" USING btree ("connection_id","created_at");--> statement-breakpoint
CREATE INDEX "administrative_audit_time" ON "administrative_audit" USING btree ("created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_user_connection_kind_event" ON "notifications" USING btree ("user_id","connection_id","kind","event_key");--> statement-breakpoint
CREATE INDEX "notifications_user_time" ON "notifications" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_outbox_connection_kind_event" ON "webhook_outbox" USING btree ("connection_id","kind","event_key");--> statement-breakpoint
CREATE INDEX "webhook_outbox_pending" ON "webhook_outbox" USING btree ("sent_at","next_attempt_at","lease_until");--> statement-breakpoint
CREATE UNIQUE INDEX "storage_pool_members_position" ON "storage_pool_members" USING btree ("pool_id","position");--> statement-breakpoint
CREATE INDEX "storage_pool_objects_member" ON "storage_pool_objects" USING btree ("pool_id","connection_id");--> statement-breakpoint
CREATE INDEX "storage_pools_team" ON "storage_pools" USING btree ("team_id");