import { sql } from "drizzle-orm";
import {
  bigint,
  integer,
  pgTable,
  text,
  index,
  check,
} from "drizzle-orm/pg-core";

import { teams } from "./users";

const timestamp = (name: string) => text(name);

export const connections = pgTable(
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
    maxFileBytes: bigint("max_file_bytes", { mode: "number" })
      .notNull()
      .default(0),
    capacityWarningBytes: bigint("capacity_warning_bytes", { mode: "number" })
      .notNull()
      .default(0),
    quotaBytes: bigint("quota_bytes", { mode: "number" }).notNull().default(0),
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

export const bucketMetrics = pgTable("bucket_metrics", {
  connectionId: text("connection_id")
    .primaryKey()
    .references(() => connections.id, { onDelete: "cascade" }),
  objectCount: integer("object_count").notNull().default(0),
  storageBytes: bigint("storage_bytes", { mode: "number" })
    .notNull()
    .default(0),
  cursor: text("cursor"),
  scanning: integer("scanning").notNull().default(0),
  scanCount: integer("scan_count").notNull().default(0),
  scanBytes: bigint("scan_bytes", { mode: "number" }).notNull().default(0),
  scanStartedAt: timestamp("scan_started_at"),
  updatedAt: timestamp("updated_at"),
});

export const activity = pgTable(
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
  (t) => [index("activity_connection").on(t.connectionId, t.createdAt.desc())],
);
