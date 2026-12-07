import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const sqlHost = process.env.SQL_HOST;
const sqlDbName = process.env.SQL_DB_NAME;
const user = process.env.SQL_ADMIN_USER;
const password = process.env.SQL_ADMIN_PASSWORD;
const usePglite = process.env.USE_PGLITE === 'true' || !sqlHost?.trim();

export default defineConfig(
  usePglite
    ? {
        schema: './src/db/schema.ts',
        out: './drizzle',
        dialect: 'postgresql',
        driver: 'pglite',
        schemaFilter: ['public'],
        dbCredentials: {
          url: process.env.PGLITE_DATA_DIR || './.local-pgdata',
        },
        verbose: true,
      }
    : {
        schema: './src/db/schema.ts',
        out: './drizzle',
        dialect: 'postgresql',
        schemaFilter: ['public'],
        dbCredentials: {
          host: sqlHost!,
          user: user!,
          password: password!,
          database: sqlDbName!,
          ssl: false,
        },
        verbose: true,
      }
);
