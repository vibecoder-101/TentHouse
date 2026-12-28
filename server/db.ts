import dotenv from 'dotenv';
import pg from 'pg';
import type { Pool, PoolClient } from 'pg';

const { Pool: PgPool } = pg;

// Load .env only when DATABASE_URL is not already defined in the environment.
// An explicit empty string (DATABASE_URL="") is preserved so callers/tests can
// force file-store mode without dotenv overwriting it.
if (process.env.DATABASE_URL === undefined) {
  dotenv.config({ quiet: true });
}

let poolInstance: Pool | null = null;

function isLocalDatabaseHost(connectionString: string): boolean {
  try {
    const { hostname } = new URL(connectionString);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '';
  } catch {
    return false;
  }
}

export function hasDatabase(): boolean {
  const url = process.env.DATABASE_URL;
  return typeof url === 'string' && url.trim().length > 0;
}

export function getPool(): Pool {
  if (poolInstance) {
    return poolInstance;
  }
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL is not configured.');
  }
  const isLocal = isLocalDatabaseHost(connectionString);
  const created = new PgPool({
    connectionString,
    max: process.env.VERCEL ? 5 : 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    ssl: isLocal ? false : { rejectUnauthorized: false },
  });
  created.on('error', (err) => {
    console.error('[db] unexpected idle client error:', err.message);
  });
  poolInstance = created;
  return created;
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original error if rollback also fails on a dropped connection.
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  const current = poolInstance;
  poolInstance = null;
  if (current) {
    await current.end();
  }
}
