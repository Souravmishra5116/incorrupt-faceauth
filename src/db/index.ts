import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _pgliteClient: unknown | undefined;
}

const connectionString =
  process.env.DATABASE_URL?.trim() || process.env.NETLIFY_DATABASE_URL?.trim() || '';
const hasSqlHost = Boolean(process.env.SQL_HOST?.trim());
const isServerlessOrProd =
  process.env.NODE_ENV === 'production' || Boolean(process.env.NETLIFY);

const useEmbeddedPglite =
  !connectionString &&
  !hasSqlHost &&
  (process.env.USE_PGLITE === 'true' || !isServerlessOrProd);

export const createPool = () => {
  if (useEmbeddedPglite) {
    return undefined as unknown as Pool;
  }
  if (!connectionString && !hasSqlHost) {
    throw new Error(
      'FATAL [DB]: Configure DATABASE_URL (or NETLIFY_DATABASE_URL / SQL_HOST) for PostgreSQL in production.'
    );
  }
  if (!global._postgresPool) {
    if (connectionString) {
      const isLocal =
        connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
      global._postgresPool = new Pool({
        connectionString,
        ssl: isLocal ? false : { rejectUnauthorized: false },
        max: isServerlessOrProd ? 3 : 10,
        connectionTimeoutMillis: 15000,
      });
    } else {
      global._postgresPool = new Pool({
        host: process.env.SQL_HOST,
        user: process.env.SQL_USER,
        password: process.env.SQL_PASSWORD,
        database: process.env.SQL_DB_NAME,
        max: 10,
        connectionTimeoutMillis: 15000,
      });
    }

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

function createDb(): NodePgDatabase<typeof schema> {
  if (useEmbeddedPglite) {
    const req = createRequire(pathToFileURL(path.resolve(process.cwd(), 'package.json')).href);
    const { PGlite } = req('@electric-sql/pglite') as typeof import('@electric-sql/pglite');
    const { drizzle: drizzlePglite } = req('drizzle-orm/pglite') as typeof import('drizzle-orm/pglite');
    if (!global._pgliteClient) {
      const dataDir = process.env.PGLITE_DATA_DIR || path.resolve(process.cwd(), '.local-pgdata');
      global._pgliteClient = new PGlite(dataDir);
      console.log(`[DB] Using embedded local PostgreSQL (PGlite) at ${dataDir}`);
    }
    return drizzlePglite(
      global._pgliteClient as InstanceType<typeof PGlite>,
      { schema }
    ) as unknown as NodePgDatabase<typeof schema>;
  }
  const pool = createPool();
  return drizzle(pool, { schema });
}

export const db: NodePgDatabase<typeof schema> = createDb();
