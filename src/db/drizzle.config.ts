import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const connectionString =
  process.env.DATABASE_URL?.trim() || process.env.NETLIFY_DATABASE_URL?.trim() || '';
const sqlHost = process.env.SQL_HOST?.trim();
const sqlDbName = process.env.SQL_DB_NAME?.trim();
const user = process.env.SQL_ADMIN_USER?.trim() || process.env.SQL_USER?.trim();
const password = process.env.SQL_ADMIN_PASSWORD?.trim() || process.env.SQL_PASSWORD?.trim();
const usePglite =
  !connectionString &&
  !sqlHost &&
  (process.env.USE_PGLITE === 'true' || process.env.NODE_ENV !== 'production');

export default defineConfig(
  connectionString
    ? {
        schema: './src/db/schema.ts',
        out: './drizzle',
        dialect: 'postgresql',
        schemaFilter: ['public'],
        dbCredentials: {
          url: connectionString,
        },
        verbose: true,
      }
    : usePglite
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
