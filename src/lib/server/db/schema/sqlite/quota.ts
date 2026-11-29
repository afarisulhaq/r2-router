import { sql } from "drizzle-orm";
import { connections } from "./connections";
import {
  integer,
  sqliteTable,
  text,
  index,
  uniqueIndex,
  primaryKey,
  check,
} from "drizzle-orm/sqlite-core";

const bool = (name: string) => integer(name, { mode: "boolean" });

const timestamp = (name: string) => text(name);

export const quotaState = sqliteTable(
  "quota_state",
  {
    connectionId: text("connection_id")
      .primaryKey()
      .references(() => connections.id, { onDelete: "cascade" }),
    generation: text("generation"),
    scanId: text("scan_id"),
    cursor: text("cursor"),
    dirty: bool("dirty").notNull().default(false),
    bytes: integer("bytes").notNull().default(0),
    objects: integer("objects").notNull().default(0),
    reconciledAt: timestamp("reconciled_at"),
  },
  (t) => [check("quota_state_dirty_check", sql`${t.dirty} IN (0, 1)`)],
);

export const quotaInventory = sqliteTable(
  "quota_inventory",
  {
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    generation: text("generation").notNull(),
    objectKey: text("object_key").notNull(),
    bytes: integer("bytes").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.connectionId, t.generation, t.objectKey] }),
    check("quota_inventory_bytes_check", sql`${t.bytes} >= 0`),
  ],
);

export const quotaReservations = sqliteTable(
  "quota_reservations",
  {
    id: text("id").primaryKey(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    objectKey: text("object_key").notNull(),
    bytes: integer("bytes").notNull(),
    objects: integer("objects").notNull(),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("quota_reservations_connection_object").on(
      t.connectionId,
      t.objectKey,
    ),
    index("quota_reservations_bucket").on(t.connectionId, t.createdAt),
    check("quota_reservations_bytes_check", sql`${t.bytes} >= 0`),
    check("quota_reservations_objects_check", sql`${t.objects} IN (0, 1)`),
  ],
);

export const quotaDaily = sqliteTable(
  "quota_daily",
  {
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    writes: integer("writes").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.connectionId, t.day] }),
    check("quota_daily_writes_check", sql`${t.writes} >= 0`),
  ],
);
