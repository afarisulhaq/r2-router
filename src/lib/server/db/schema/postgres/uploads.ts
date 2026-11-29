import { connections } from "./connections";
import {
  bigint,
  integer,
  pgTable,
  text,
  index,
  primaryKey,
} from "drizzle-orm/pg-core";

const timestamp = (name: string) => text(name);

export const uploadSessions = pgTable(
  "upload_sessions",
  {
    id: text("id").primaryKey(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    objectKey: text("object_key").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    partSize: integer("part_size").notNull(),
    createdAt: timestamp("created_at").notNull(),
    status: text("status").notNull().default("uploading"),
    source: text("source").notNull().default("app"),
  },
  (t) => [index("upload_sessions_connection").on(t.connectionId, t.status)],
);

export const uploadParts = pgTable(
  "upload_parts",
  {
    uploadId: text("upload_id")
      .notNull()
      .references(() => uploadSessions.id, { onDelete: "cascade" }),
    partNumber: integer("part_number").notNull(),
    sha256: text("sha256").notNull(),
    etag: text("etag").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.uploadId, t.partNumber] })],
);
