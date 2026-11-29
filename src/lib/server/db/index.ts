import { drizzle as drizzleD1 } from 'drizzle-orm/d1';
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-http';
import { neon } from '@neondatabase/serverless';
import { sqliteSchema } from './schema/sqlite/index';
import { postgresSchema } from './schema/postgres/index';

export interface DatabaseEnvironment {
  DB?: D1Database;
  DATABASE_URL?: string;
}

export function createDatabase(environment: DatabaseEnvironment) {
  if (environment.DATABASE_URL) {
    const client = neon(environment.DATABASE_URL);
    return drizzleNeon(client, { schema: postgresSchema });
  }

  if (!environment.DB) throw new Error('Cloudflare D1 binding DB belum dikonfigurasi.');
  return drizzleD1(environment.DB, { schema: sqliteSchema });
}

export type SQLiteDatabase = ReturnType<typeof drizzleD1<typeof sqliteSchema>>;
export type PostgresDatabase = ReturnType<typeof drizzleNeon<typeof postgresSchema>>;
