import { defineConfig } from 'drizzle-kit';


const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL tidak ditemukan. Isi .env atau environment variable DATABASE_URL.');

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/lib/server/db/schema/postgres/index.ts',
  out: './drizzle/migrations/postgres',
  dbCredentials: { url },
  strict: true,
  verbose: true
});
