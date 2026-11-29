import { sql } from "drizzle-orm";
import {
  integer,
  sqliteTable,
  text,
  index,
  check,
} from "drizzle-orm/sqlite-core";

const bool = (name: string) => integer(name, { mode: "boolean" });

import { teams } from "./users";

const timestamp = (name: string) => text(name);

export const connections = sqliteTable(
  "connections",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    accountId: text("account_id").notNull(),
    bucket: text("bucket").notNull(),
    jurisdiction: text("jurisdiction").notNull().default(""),
    accessKeyCipher: text("access_key_cipher").notNull(),
    secretKeyCipher: text("secret_key_cipher").notNull(),
    createdAt: timestamp("created_at").notNull(),
    maxFileBytes: integer("max_file_bytes").notNull().default(0),
    capacityWarningBytes: integer("capacity_warning_bytes")
      .notNull()
      .default(0),
    quotaBytes: integer("quota_bytes").notNull().default(0),
    quotaObjects: integer("quota_objects").notNull().default(0),
    quotaDailyWrites: integer("quota_daily_writes").notNull().default(0),
    // Tim pemilik bucket. Nullable di DB (kolom FK baru di SQLite tidak boleh NOT NULL); kode memperlakukan null sebagai tanpa pemilik.
    teamId: text("team_id").references(() => teams.id, { onDelete: "restrict" }),
  },
  (t) => [
    index("connections_team").on(t.teamId),
    index("connections_physical_bucket").on(
      sql`lower(${t.accountId})`,
      t.jurisdiction,
      t.bucket,
    ),
    check("connections_quota_bytes_check", sql`${t.quotaBytes} >= 0`),
    check("connections_quota_objects_check", sql`${t.quotaObjects} >= 0`),
    check(
      "connections_quota_daily_writes_check",
      sql`${t.quotaDailyWrites} >= 0`,
    ),
  ],
);

export const bucketMetrics = sqliteTable("bucket_metrics", {
  connectionId: text("connection_id")
    .primaryKey()
    .references(() => connections.id, { onDelete: "cascade" }),
  objectCount: integer("object_count").notNull().default(0),
  storageBytes: integer("storage_bytes").notNull().default(0),
  cursor: text("cursor"),
  scanning: bool("scanning").notNull().default(false),
  scanCount: integer("scan_count").notNull().default(0),
  scanBytes: integer("scan_bytes").notNull().default(0),
  scanStartedAt: timestamp("scan_started_at"),
  updatedAt: timestamp("updated_at"),
});

export const activity = sqliteTable(
  "activity",
  {
    id: text("id").primaryKey(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    objectKey: text("object_key"),
    detail: text("detail"),
    createdAt: timestamp("created_at").notNull(),
    actorId: text("actor_id").notNull().default("admin"),
  },
  (t) => [
    index("activity_connection").on(t.connectionId, sql`${t.createdAt} DESC`),
  ],
);
