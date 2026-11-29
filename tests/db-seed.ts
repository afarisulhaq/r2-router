import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { testDatabase } from './db';
import { postgresSchema } from '../src/lib/server/db/schema/postgres';
import { sqliteSchema } from '../src/lib/server/db/schema/sqlite';
import { seedDevelopmentData, seedSystemData, type SeedDatabase, type SeedSchema } from '../src/lib/server/db/seed';

async function run(dialect: 'sqlite' | 'postgres') {
  const database = testDatabase();
  const schema = (dialect === 'postgres' ? postgresSchema : sqliteSchema) as SeedSchema;
  const drizzle = database.drizzle as unknown as SeedDatabase;
  const notificationRecipients = dialect === 'postgres' ? postgresSchema.notificationRecipients : sqliteSchema.notificationRecipients;
  const users = dialect === 'postgres' ? postgresSchema.users : sqliteSchema.users;

  try {
    await seedSystemData(drizzle, schema, dialect);
    await seedSystemData(drizzle, schema, dialect);
    const recipients = await database.drizzle.select().from(notificationRecipients);
    assert.equal(recipients.length, 1, `${dialect}: system seed must not duplicate admin recipient`);
    assert.equal(recipients[0]?.userId, 'admin');
    assert.equal(recipients[0]?.capacity, dialect === 'postgres' ? 1 : true);
    assert.equal(recipients[0]?.failure, dialect === 'postgres' ? 1 : true);

    await database.drizzle.update(notificationRecipients).set({ capacity: dialect === 'postgres' ? 0 : false });
    await seedSystemData(drizzle, schema, dialect);
    const [preservedRecipient] = await database.drizzle.select().from(notificationRecipients);
    assert.equal(preservedRecipient?.capacity, dialect === 'postgres' ? 0 : false, `${dialect}: system seed must preserve admin preferences`);

    assert.equal(await seedDevelopmentData(drizzle, schema, dialect, undefined), false);
    await assert.rejects(() => seedDevelopmentData(drizzle, schema, dialect, {
      name: 'Dev User', email: 'dev@example.test', password: 'short',
    }), /minimal 8 karakter/);

    const devUser = { name: 'Development User', email: 'DEV@example.test', password: 'devpas88' };
    assert.equal(await seedDevelopmentData(drizzle, schema, dialect, devUser), true);
    assert.equal(await seedDevelopmentData(drizzle, schema, dialect, devUser), true);
    const [created] = await database.drizzle.select().from(users).where(eq(users.email, 'dev@example.test'));
    assert.ok(created);
    assert.equal(created.name, 'Development User');
    assert.equal(created.disabled, dialect === 'postgres' ? 0 : false);
    assert.equal(created.mustChangePassword, dialect === 'postgres' ? 0 : false);
    assert.notEqual(created.passwordHash, devUser.password);
    assert.ok(created.passwordSalt);
    assert.equal(created.role, 'member', `${dialect}: development seed role defaults to member`);

    await assert.rejects(() => seedDevelopmentData(drizzle, schema, dialect, {
      name: 'Bad Role', email: 'badrole@example.test', password: 'devpas88', role: 'owner' as unknown as 'admin',
    }), /admin.*member/);
    assert.equal(await seedDevelopmentData(drizzle, schema, dialect, { name: 'Dev Admin', email: 'devadmin@example.test', password: 'devpas88', role: 'admin' }), true);
    const [seededAdmin] = await database.drizzle.select().from(users).where(eq(users.email, 'devadmin@example.test'));
    assert.equal(seededAdmin?.role, 'admin', `${dialect}: development seed can create an admin`);

    await database.drizzle.update(users).set({ name: 'Manually Updated' }).where(eq(users.email, 'dev@example.test'));
    await seedDevelopmentData(drizzle, schema, dialect, { ...devUser, name: 'Overwritten Name', password: 'another-development-password-123' });
    const [preservedUser] = await database.drizzle.select().from(users).where(eq(users.email, 'dev@example.test'));
    assert.equal(preservedUser?.name, 'Manually Updated', `${dialect}: development seed must not overwrite an existing account`);
    await seedDevelopmentData(drizzle, schema, dialect, { name: 'Dev Admin', email: 'devadmin@example.test', password: 'devpas88', role: 'member' });
    const [stillAdmin] = await database.drizzle.select().from(users).where(eq(users.email, 'devadmin@example.test'));
    assert.equal(stillAdmin?.role, 'admin', `${dialect}: re-seeding must not change an existing account's role`);

    console.log(`Passed: ${dialect} system/development seed, idempotency, and existing-data preservation.`);
  } finally {
    await database.close();
  }
}

if (process.env.R2_TEST_POSTGRES === '1') await run('postgres');
else await run('sqlite');
