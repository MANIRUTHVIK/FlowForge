import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';

export type Database = NodePgDatabase<typeof schema>;

export function createDbPool(connectionString: string): { pool: Pool; db: Database } {
  const pool = new Pool({
    connectionString,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on('error', () => {
    // Prevent unhandled 'error' event crash when Neon closes idle connections
  });
  const db = drizzle(pool, { schema });
  return { pool, db };
}

/**
 * Executes a callback inside a PostgreSQL transaction with `app.current_tenant_id`
 * scoped to the transaction (`SET LOCAL` via `set_config(..., true)`).
 * PostgreSQL RLS policies fail closed if this is omitted or empty.
 */
export async function withTenantContext<T>(
  db: Database,
  tenantId: string,
  fn: (tx: Database) => Promise<T>,
): Promise<T> {
  if (!tenantId) {
    throw new Error('withTenantContext requires a non-empty tenantId');
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`);
    return fn(tx as unknown as Database);
  });
}
