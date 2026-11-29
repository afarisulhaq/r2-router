import { sql } from "drizzle-orm";
import { connections } from "./connections";
import {
  integer,
  sqliteTable,
  text,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/sqlite-core";

const bool = (name: string) => integer(name, { mode: "boolean" });

const timestamp = (name: string) => text(name);

export const administrativeAudit = sqliteTable(
  "administrative_audit",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    action: text("action").notNull(),
    subject: text("subject").notNull(),
    detail: text("detail"),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [
    index("administrative_audit_time").on(
      sql`${t.createdAt} DESC`,
      sql`${t.id} DESC`,
    ),
  ],
);

export const notificationRecipients = sqliteTable(
  "notification_recipients",
  {
    userId: text("user_id").primaryKey(),
    capacity: bool("capacity").notNull(),
    failure: bool("failure").notNull(),
  },
  (t) => [
    check(
      "notification_recipients_capacity_check",
      sql`${t.capacity} IN (0, 1)`,
    ),
    check("notification_recipients_failure_check", sql`${t.failure} IN (0, 1)`),
  ],
);

export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    eventKey: text("event_key").notNull(),
    createdAt: timestamp("created_at").notNull(),
    readAt: timestamp("read_at"),
  },
  (t) => [
    uniqueIndex("notifications_user_connection_kind_event").on(
      t.userId,
      t.connectionId,
      t.kind,
      t.eventKey,
    ),
    index("notifications_user_time").on(t.userId, sql`${t.createdAt} DESC`),
    check(
      "notifications_kind_check",
      sql`${t.kind} IN ('capacity', 'failure')`,
    ),
  ],
);

export const webhookOutbox = sqliteTable(
  "webhook_outbox",
  {
    id: text("id").primaryKey(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    eventKey: text("event_key").notNull(),
    createdAt: timestamp("created_at").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at").notNull(),
    lease: text("lease"),
    leaseUntil: timestamp("lease_until"),
    sentAt: timestamp("sent_at"),
  },
  (t) => [
    uniqueIndex("webhook_outbox_connection_kind_event").on(
      t.connectionId,
      t.kind,
      t.eventKey,
    ),
    index("webhook_outbox_pending").on(t.sentAt, t.nextAttemptAt, t.leaseUntil),
    check(
      "webhook_outbox_kind_check",
      sql`${t.kind} IN ('capacity', 'failure')`,
    ),
  ],
);
