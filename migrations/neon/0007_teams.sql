-- Tim: setiap pengguna mendapat tim pribadi; izin bucket pindah dari per-pengguna (bucket_access)
-- ke per-tim (team_bucket_access). Pemilik tim dapat mengundang pengguna lain.
CREATE TABLE "teams" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"personal" integer DEFAULT 0 NOT NULL,
	"created_at" text NOT NULL
);

CREATE TABLE "team_members" (
	"team_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "team_members_team_id_user_id_pk" PRIMARY KEY("team_id","user_id"),
	CONSTRAINT "team_members_role_check" CHECK ("team_members"."role" IN ('owner', 'member'))
);

CREATE TABLE "team_bucket_access" (
	"team_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"permission" text NOT NULL,
	CONSTRAINT "team_bucket_access_team_id_connection_id_pk" PRIMARY KEY("team_id","connection_id"),
	CONSTRAINT "team_bucket_access_permission_check" CHECK ("team_bucket_access"."permission" IN ('read', 'write'))
);

ALTER TABLE "team_members" ADD CONSTRAINT "team_members_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "team_bucket_access" ADD CONSTRAINT "team_bucket_access_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "team_bucket_access" ADD CONSTRAINT "team_bucket_access_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX "teams_personal" ON "teams" USING btree ("personal");
CREATE INDEX "team_members_user" ON "team_members" USING btree ("user_id");
CREATE INDEX "team_bucket_access_connection" ON "team_bucket_access" USING btree ("connection_id");
-- Setiap pengguna yang sudah ada mendapat tim pribadi (id 'team-<user id>') dan menjadi owner-nya.
INSERT INTO "teams" ("id", "name", "personal", "created_at")
SELECT 'team-' || "id", "name" || '''s team', 1, "created_at" FROM "users";
INSERT INTO "team_members" ("team_id", "user_id", "role", "created_at")
SELECT 'team-' || "id", "id", 'owner', "created_at" FROM "users";
-- bucket_access (per pengguna) menjadi team_bucket_access (per tim): izin lama pindah ke tim pribadi pemiliknya.
INSERT INTO "team_bucket_access" ("team_id", "connection_id", "permission")
SELECT 'team-' || "user_id", "connection_id", "permission" FROM "bucket_access";
DROP TABLE "bucket_access";
