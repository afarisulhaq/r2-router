import { sql } from "drizzle-orm";
import { connections } from "./connections";
import {
  bigint,
  integer,
  pgTable,
  text,
  index,
  uniqueIndex,
  primaryKey,
  check,
} from "drizzle-orm/pg-core";

const timestamp = (name: string) => text(name);

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    passwordSalt: text("password_salt").notNull(),
    disabled: integer("disabled").notNull().default(0),
    sessionVersion: integer("session_version").notNull().default(1),
    mustChangePassword: integer("must_change_password").notNull().default(0),
    createdAt: timestamp("created_at").notNull(),
    // "admin" | "member"; divalidasi di aplikasi (lihat USER_ROLES di security.ts).
    role: text("role").notNull().default("member"),
    // ID akun Google (klaim "sub"); diisi saat login Google pertama dan dipakai sebagai identitas tetap.
    googleSub: text("google_sub"),
  },
  (t) => [
    uniqueIndex("users_email_casefold").on(sql`lower(${t.email})`),
    uniqueIndex("users_google_sub").on(t.googleSub),
  ],
);

// Tim = pemilik bucket dan unit kerja bersama. Setiap pengguna otomatis punya satu tim pribadi (personal = true).
export const teams = pgTable(
  "teams",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    personal: integer("personal").notNull().default(0),
    createdAt: timestamp("created_at").notNull(),
    // Algoritma routing pool "semua akun" milik tim: priority | round-robin | free-space (divalidasi di aplikasi).
    routingMethod: text("routing_method").notNull().default("round-robin"),
  },
  (t) => [index("teams_personal").on(t.personal)],
);

export const teamMembers = pgTable(
  "team_members",
  {
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // "owner" | "member"; owner boleh mengundang/mengeluarkan anggota tim.
    role: text("role").notNull().default("member"),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.teamId, t.userId] }),
    index("team_members_user").on(t.userId),
    check("team_members_role_check", sql`${t.role} IN ('owner', 'member')`),
  ],
);

// Izin bucket per anggota. Bucket dimiliki satu tim (connections.team_id); owner tim otomatis punya akses penuh,
// sedangkan anggota biasa hanya mendapat izin read/write pada bucket yang diberikan owner di sini.
export const teamMemberAccess = pgTable(
  "team_member_access",
  {
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    permission: text("permission").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.teamId, t.userId, t.connectionId] }),
    index("team_member_access_connection").on(t.connectionId),
    index("team_member_access_user").on(t.userId),
    check(
      "team_member_access_permission_check",
      sql`${t.permission} IN ('read', 'write')`,
    ),
  ],
);

export const loginAttempts = pgTable(
  "login_attempts",
  {
    identity: text("identity").notNull(),
    windowStart: bigint("window_start", { mode: "number" }).notNull(),
    attempts: integer("attempts").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.identity, t.windowStart] })],
);

export const s3Keys = pgTable(
  "s3_keys",
  {
    accessKeyId: text("access_key_id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    permission: text("permission").notNull(),
    secretCipher: text("secret_cipher").notNull(),
    createdAt: timestamp("created_at").notNull(),
    revoked: integer("revoked").notNull().default(0),
  },
  (t) => [
    index("s3_keys_connection").on(t.connectionId, t.ownerId),
    check(
      "s3_keys_permission_check",
      sql`${t.permission} IN ('read', 'write')`,
    ),
  ],
);
