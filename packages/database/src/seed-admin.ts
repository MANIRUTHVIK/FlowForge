import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { createDbPool } from './client.js';
import { platformAdmins } from './schema.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../../../.env') });
config();

async function main() {
  const adminUrl = process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!adminUrl) {
    throw new Error('DATABASE_ADMIN_URL or DATABASE_URL must be set');
  }

  // 1. Verify app_user connection if DATABASE_URL is configured
  if (appUrl) {
    const appConn = createDbPool(appUrl);
    try {
      await appConn.pool.query('SELECT 1');
      console.log('Verified DATABASE_URL (app_user) connection.');
    } finally {
      await appConn.pool.end();
    }
  }

  // 2. Ensure single Platform Super Admin exists (no demo tenants/workflows)
  const { pool, db } = createDbPool(adminUrl);
  try {
    const email = process.env.SUPER_ADMIN_EMAIL ?? 'superadmin@flowforge.local';
    const password = process.env.SUPER_ADMIN_PASSWORD ?? 'ChangeMeSuperAdmin123!';
    const existing = await db
      .select()
      .from(platformAdmins)
      .where(eq(platformAdmins.email, email))
      .limit(1);

    if (existing.length === 0) {
      await db.insert(platformAdmins).values({
        email,
        name: 'Platform Super Admin',
        passwordHash: await argon2.hash(password),
      });
      console.log(`Created Platform Super Admin: ${email}`);
    } else {
      console.log(`Platform Super Admin already exists: ${email}`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Failed to seed super admin:', err);
  process.exit(1);
});
