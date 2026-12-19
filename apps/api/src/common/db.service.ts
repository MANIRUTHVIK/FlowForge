import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { Pool } from 'pg';
import {
  auditLogs,
  createDbPool,
  withTenantContext,
  type Database,
} from '@flowforge/database';

@Injectable()
export class DbService implements OnModuleDestroy {
  readonly appPool: Pool;
  readonly appDb: Database;
  readonly adminPool: Pool;
  readonly adminDb: Database;

  constructor() {
    const appUrl = process.env.DATABASE_URL ?? process.env.DATABASE_ADMIN_URL;
    const adminUrl = process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;
    if (!appUrl || !adminUrl) {
      throw new Error('DATABASE_URL must be configured');
    }

    const app = createDbPool(appUrl);
    this.appPool = app.pool;
    this.appDb = app.db;

    const admin = createDbPool(adminUrl);
    this.adminPool = admin.pool;
    this.adminDb = admin.db;
  }

  async withTenant<T>(tenantId: string, fn: (tx: Database) => Promise<T>): Promise<T> {
    return withTenantContext(this.appDb, tenantId, fn);
  }

  async writeAuditLog(
    tx: Database,
    params: {
      tenantId: string;
      actorUserId?: string | null;
      action: string;
      resourceType: string;
      resourceId: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    await tx.insert(auditLogs).values({
      tenantId: params.tenantId,
      actorUserId: params.actorUserId ?? null,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      metadataJson: params.metadata ?? {},
    });
  }

  async onModuleDestroy() {
    await Promise.all([this.appPool.end(), this.adminPool.end()]);
  }
}
