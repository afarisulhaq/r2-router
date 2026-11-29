export interface SeedSchema {
  notificationRecipients: unknown;
  users: unknown;
  teams: unknown;
  teamMembers: unknown;
}

export interface SeedDatabase {
  insert(table: unknown): {
    values(values: Record<string, unknown>): {
      onConflictDoNothing(): PromiseLike<unknown>;
    };
  };
}

export interface DevelopmentSeedUser {
  name: string;
  email: string;
  password: string;
  // Default "member"; akun fixture development biasanya diberi "admin".
  role?: "admin" | "member";
}

export type SeedDialect = "sqlite" | "postgres";

export async function seedSystemData(
  database: SeedDatabase,
  schema: SeedSchema,
  dialect: SeedDialect,
) {
  await database
    .insert(schema.notificationRecipients)
    .values({
      userId: "admin",
      capacity: dialect === "postgres" ? 1 : true,
      failure: dialect === "postgres" ? 1 : true,
    })
    .onConflictDoNothing();
}

export async function seedDevelopmentData(
  database: SeedDatabase,
  schema: SeedSchema,
  dialect: SeedDialect,
  user: DevelopmentSeedUser | undefined,
) {
  if (!user) return false;

  const name = user.name.trim();
  const email = user.email.trim().toLowerCase();
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(
      "Development seed membutuhkan nama dan alamat email yang valid.",
    );
  }
  if (user.password.length < 8) {
    throw new Error("Password development seed harus minimal 8 karakter.");
  }

  const { hashPassword, isUserRole } = await import("../security");
  const role = user.role ?? "member";
  if (!isUserRole(role)) {
    throw new Error('Role development seed harus "admin" atau "member".');
  }
  const password = await hashPassword(user.password);
  const now = new Date().toISOString();
  await database
    .insert(schema.users)
    .values({
      id: `dev-seed:${email}`,
      name,
      email,
      passwordHash: password.hash,
      passwordSalt: password.salt,
      role,
      disabled: dialect === "postgres" ? 0 : false,
      sessionVersion: 1,
      mustChangePassword: dialect === "postgres" ? 0 : false,
      createdAt: now,
    })
    .onConflictDoNothing();
  // Tim pribadi: setiap pengguna punya satu dan menjadi owner-nya (lihat teams.ts).
  const teamId = `team-dev-seed:${email}`;
  await database
    .insert(schema.teams)
    .values({ id: teamId, name: `${name}'s team`, personal: dialect === "postgres" ? 1 : true, createdAt: now })
    .onConflictDoNothing();
  await database
    .insert(schema.teamMembers)
    .values({ teamId, userId: `dev-seed:${email}`, role: "owner", createdAt: now })
    .onConflictDoNothing();

  return true;
}
