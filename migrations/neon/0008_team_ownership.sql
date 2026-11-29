-- Tim memiliki bucket: connections.team_id, dan izin per anggota (team_member_access) menggantikan team_bucket_access.
-- Bucket lama pindah ke tim pribadi admin tertua; orang yang dulu punya akses menjadi member tim itu dengan izin yang sama.
CREATE TABLE "team_member_access" (
	"team_id" text NOT NULL,
	"user_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"permission" text NOT NULL,
	CONSTRAINT "team_member_access_team_id_user_id_connection_id_pk" PRIMARY KEY("team_id","user_id","connection_id"),
	CONSTRAINT "team_member_access_permission_check" CHECK ("team_member_access"."permission" IN ('read', 'write'))
);
;
ALTER TABLE "connections" ADD COLUMN "team_id" text;
ALTER TABLE "team_member_access" ADD CONSTRAINT "team_member_access_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "team_member_access" ADD CONSTRAINT "team_member_access_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "team_member_access" ADD CONSTRAINT "team_member_access_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX "team_member_access_connection" ON "team_member_access" USING btree ("connection_id");
CREATE INDEX "team_member_access_user" ON "team_member_access" USING btree ("user_id");
ALTER TABLE "connections" ADD CONSTRAINT "connections_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;
CREATE INDEX "connections_team" ON "connections" USING btree ("team_id");
-- Bucket yang sudah ada pindah ke tim pribadi admin tertua; tanpa admin, bucket tidak punya pemilik.
UPDATE "connections" SET "team_id" = (SELECT 'team-' || "id" FROM "users" WHERE "role" = 'admin' ORDER BY "created_at", "id" LIMIT 1);
-- Orang yang dulu punya akses lewat tim mana pun menjadi member tim pemilik bucket.
INSERT INTO "team_members" ("team_id", "user_id", "role", "created_at")
SELECT c."team_id", m."user_id", 'member', MIN(m."created_at")
FROM "team_bucket_access" a
JOIN "connections" c ON c."id" = a."connection_id"
JOIN "team_members" m ON m."team_id" = a."team_id"
WHERE c."team_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "team_members" x WHERE x."team_id" = c."team_id" AND x."user_id" = m."user_id")
GROUP BY c."team_id", m."user_id";
-- Admin lain dulu mengakses semua bucket; agar tidak kehilangan akses mereka menjadi member dengan izin write.
INSERT INTO "team_members" ("team_id", "user_id", "role", "created_at")
SELECT o."team_id", u."id", 'member', u."created_at"
FROM "users" u
CROSS JOIN (SELECT DISTINCT "team_id" FROM "connections" WHERE "team_id" IS NOT NULL) o
WHERE u."role" = 'admin'
  AND NOT EXISTS (SELECT 1 FROM "team_members" x WHERE x."team_id" = o."team_id" AND x."user_id" = u."id");
INSERT INTO "team_member_access" ("team_id", "user_id", "connection_id", "permission")
SELECT c."team_id", u."id", c."id", 'write'
FROM "users" u
CROSS JOIN "connections" c
WHERE u."role" = 'admin' AND c."team_id" IS NOT NULL AND c."team_id" <> 'team-' || u."id"
ON CONFLICT DO NOTHING;
-- Izin lama per tim menjadi izin per member (izin tertinggi menang); owner tim pemilik tidak butuh baris izin.
INSERT INTO "team_member_access" ("team_id", "user_id", "connection_id", "permission")
SELECT c."team_id", m."user_id", a."connection_id",
  CASE WHEN MAX(CASE a."permission" WHEN 'write' THEN 1 ELSE 0 END) = 1 THEN 'write' ELSE 'read' END
FROM "team_bucket_access" a
JOIN "connections" c ON c."id" = a."connection_id"
JOIN "team_members" m ON m."team_id" = a."team_id"
WHERE c."team_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "team_members" x WHERE x."team_id" = c."team_id" AND x."user_id" = m."user_id" AND x."role" = 'owner')
GROUP BY c."team_id", m."user_id", a."connection_id"
ON CONFLICT DO NOTHING;
DROP TABLE "team_bucket_access" CASCADE;
