import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { Pool } from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../../../.env') });
config();

async function main() {
  const connectionString = process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_ADMIN_URL or DATABASE_URL must be set');
  }

  const pool = new Pool({ connectionString });
  const sqlContent = readFileSync(join(__dirname, 'rls.sql'), 'utf8');

  try {
    await pool.query(sqlContent);
    console.log('PostgreSQL RLS policies and resolve_webhook_token() applied successfully.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Failed to apply RLS:', err);
  process.exit(1);
});
