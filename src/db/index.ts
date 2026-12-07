import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { PGlite } from '@electric-sql/pglite';
import { Pool } from 'pg';
import path from 'node:path';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _pgliteClient: PGlite | undefined;
}

const useEmbeddedPglite =
  process.env.USE_PGLITE === 'true' || !process.env.SQL_HOST?.trim();

export const createPool = () => {
  if (useEmbeddedPglite) {
    return undefined as unknown as Pool;
  }
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

function createDb(): NodePgDatabase<typeof schema> {
  if (useEmbeddedPglite) {
    if (!global._pgliteClient) {
      const dataDir = process.env.PGLITE_DATA_DIR || path.resolve(process.cwd(), '.local-pgdata');
      global._pgliteClient = new PGlite(dataDir);
      console.log(`[DB] Using embedded local PostgreSQL (PGlite) at ${dataDir}`);
    }
    return drizzlePglite(global._pgliteClient, { schema }) as unknown as NodePgDatabase<typeof schema>;
  }
  const pool = createPool();
  return drizzle(pool, { schema });
}

export const db: NodePgDatabase<typeof schema> = createDb();
