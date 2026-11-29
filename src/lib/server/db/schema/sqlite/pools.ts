import { connections } from "./connections";
import { sql } from "drizzle-orm";
import {
  integer,
  sqliteTable,
  text,
  index,
  uniqueIndex,
  primaryKey,
  foreignKey,
  check,
} from "drizzle-orm/sqlite-core";

const bool = (name: string) => integer(name, { mode: "boolean" });

const timestamp = (name: string) => text(name);

export const bucketPolicyLocks = sqliteTable(
  "bucket_policy_locks",
  {
    accountId: text("account_id").notNull(),
    jurisdiction: text("jurisdiction").notNull(),
    bucket: text("bucket").notNull(),
    policy: text("policy").notNull(),
    owner: text("owner").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.jurisdiction, t.bucket, t.policy] }),
  ],
);

export const storagePools = sqliteTable(
  "storage_pools",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull().unique(),
    method: text("method").notNull(),
    placementCursor: integer("placement_cursor").notNull().default(0),
    // Tim pemilik virtual bucket; satu tim boleh punya banyak bucket. Null untuk pool lama tanpa pemilik.
    teamId: text("team_id"),
  },
  (t) => [
    check(
      "storage_pools_method_check",
      sql`${t.method} IN ('priority', 'round-robin', 'free-space')`,
    ),
    index("storage_pools_team").on(t.teamId),
  ],
);

export const storagePoolMembers = sqliteTable(
  "storage_pool_members",
  {
    poolId: text("pool_id")
      .notNull()
      .references(() => storagePools.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "restrict" }),
    position: integer("position").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.poolId, t.connectionId] }),
    uniqueIndex("storage_pool_members_position").on(t.poolId, t.position),
  ],
);

export const storagePoolKeys = sqliteTable(
  "storage_pool_keys",
  {
    accessKeyId: text("access_key_id").primaryKey(),
    poolId: text("pool_id")
      .notNull()
      .references(() => storagePools.id, { onDelete: "cascade" }),
    permission: text("permission").notNull(),
    secretCipher: text("secret_cipher").notNull(),
    createdAt: timestamp("created_at").notNull(),
    // Diisi untuk key pool tim (pemilik, nama pengingat, dicabut); kosong/default untuk key pool buatan admin.
    ownerId: text("owner_id"),
    name: text("name").notNull().default(""),
    revoked: bool("revoked").notNull().default(false),
  },
  (t) => [
    check(
      "storage_pool_keys_permission_check",
      sql`${t.permission} IN ('read', 'write')`,
    ),
  ],
);

export const storagePoolObjects = sqliteTable(
  "storage_pool_objects",
  {
    poolId: text("pool_id").notNull(),
    objectKey: text("object_key").notNull(),
    connectionId: text("connection_id").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    etag: text("etag").notNull().default(""),
    modifiedAt: timestamp("modified_at").notNull(),
    uploadId: text("upload_id"),
    state: text("state").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.poolId, t.objectKey] }),
    index("storage_pool_objects_member").on(t.poolId, t.connectionId),
    foreignKey({
      columns: [t.poolId, t.connectionId],
      foreignColumns: [
        storagePoolMembers.poolId,
        storagePoolMembers.connectionId,
      ],
    }),
    check("storage_pool_objects_size_check", sql`${t.sizeBytes} >= 0`),
    check(
      "storage_pool_objects_state_check",
      sql`${t.state} IN ('pending', 'ready', 'deleting', 'finalizing', 'deleted')`,
    ),
  ],
);

export const storagePoolScans = sqliteTable(
  "storage_pool_scans",
  {
    poolId: text("pool_id").notNull(),
    connectionId: text("connection_id").notNull(),
    scanId: text("scan_id").notNull(),
    cursor: text("cursor").notNull().default(""),
    done: bool("done").notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.poolId, t.connectionId] }),
    foreignKey({
      columns: [t.poolId, t.connectionId],
      foreignColumns: [
        storagePoolMembers.poolId,
        storagePoolMembers.connectionId,
      ],
    }),
  ],
);

export const storagePoolCandidates = sqliteTable(
  "storage_pool_candidates",
  {
    poolId: text("pool_id").notNull(),
    connectionId: text("connection_id").notNull(),
    objectKey: text("object_key").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    etag: text("etag").notNull(),
    modifiedAt: timestamp("modified_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.poolId, t.objectKey, t.connectionId] }),
    foreignKey({
      columns: [t.poolId, t.connectionId],
      foreignColumns: [
        storagePoolMembers.poolId,
        storagePoolMembers.connectionId,
      ],
    }),
    check("storage_pool_candidates_size_check", sql`${t.sizeBytes} >= 0`),
  ],
);
