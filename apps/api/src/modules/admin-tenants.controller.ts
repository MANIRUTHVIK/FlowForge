import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import argon2 from 'argon2';
import { desc, eq } from 'drizzle-orm';
import { CreateTenantDtoSchema, type CreateTenantDto } from '@flowforge/contracts';
import { tenantSettings, tenants, users } from '@flowforge/database';
import { generateOpaqueToken, ok } from '@flowforge/shared';
import { JwtAuthGuard, SuperAdminGuard } from '../common/auth.guards.js';
import { DbService } from '../common/db.service.js';
import { ZodValidationPipe } from '../common/zod.pipe.js';

@Controller('api/v1/admin/tenants')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
export class AdminTenantsController {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  @Get()
  async listTenants() {
    const rows = await this.db.adminDb
      .select()
      .from(tenants)
      .orderBy(desc(tenants.createdAt));
    return ok(rows);
  }

  @Post()
  async createTenant(@Body(new ZodValidationPipe(CreateTenantDtoSchema)) body: CreateTenantDto) {
    const existing = await this.db.adminDb
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.slug, body.slug))
      .limit(1);

    if (existing.length > 0) {
      throw new BadRequestException(`Tenant slug "${body.slug}" already exists`);
    }

    const passwordHash = await argon2.hash(body.adminPassword);

    const created = await this.db.adminDb.transaction(async (tx) => {
      const [tenant] = await tx
        .insert(tenants)
        .values({ name: body.name, slug: body.slug, status: 'ACTIVE' })
        .returning();

      await tx.insert(tenantSettings).values({
        tenantId: tenant!.id,
        timezone: body.timezone,
        webhookSigningSecret: generateOpaqueToken('tsec'),
        rateLimitCeiling: body.rateLimitCeiling,
      });

      const [adminUser] = await tx
        .insert(users)
        .values({
          tenantId: tenant!.id,
          email: body.adminEmail,
          name: body.adminName,
          passwordHash,
          role: 'TENANT_ADMIN',
        })
        .returning({ id: users.id, email: users.email, name: users.name, role: users.role });

      return { tenant: tenant!, adminUser: adminUser! };
    });

    return ok(created, 'Tenant provisioned successfully');
  }

  @Patch(':id/suspend')
  async suspendTenant(@Param('id') id: string) {
    const [updated] = await this.db.adminDb
      .update(tenants)
      .set({ status: 'SUSPENDED', updatedAt: new Date() })
      .where(eq(tenants.id, id))
      .returning();

    if (!updated) throw new NotFoundException('Tenant not found');
    return ok(updated, 'Tenant suspended');
  }

  @Patch(':id/activate')
  async activateTenant(@Param('id') id: string) {
    const [updated] = await this.db.adminDb
      .update(tenants)
      .set({ status: 'ACTIVE', updatedAt: new Date() })
      .where(eq(tenants.id, id))
      .returning();

    if (!updated) throw new NotFoundException('Tenant not found');
    return ok(updated, 'Tenant activated');
  }

  @Delete(':id')
  async deleteTenant(@Param('id') id: string) {
    const [deleted] = await this.db.adminDb
      .delete(tenants)
      .where(eq(tenants.id, id))
      .returning();

    if (!deleted) throw new NotFoundException('Tenant not found');
    return ok({ deletedId: deleted.id }, 'Tenant and all data deleted');
  }
}
