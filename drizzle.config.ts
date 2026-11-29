import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/lib/server/db/schema/sqlite/index.ts',
  out: './drizzle/migrations/sqlite',
  strict: true,
  verbose: true
});
