import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import argon2 from 'argon2';
import { and, count, desc, eq, gte, lte, type SQL } from 'drizzle-orm';
import {
  CreateUserDtoSchema,
  UpdateTenantSettingsDtoSchema,
  type CreateUserDto,
  type UpdateTenantSettingsDto,
} from '@flowforge/contracts';
import { auditLogs, tenantSettings, users } from '@flowforge/database';
import { generateOpaqueToken, ok } from '@flowforge/shared';
import {
  CurrentUser,
  JwtAuthGuard,
  TenantAdminGuard,
  TenantUserGuard,
  type AuthPrincipal,
} from '../common/auth.guards.js';
import { DbService } from '../common/db.service.js';
import { ZodValidationPipe } from '../common/zod.pipe.js';

@Controller('api/v1/tenant')
@UseGuards(JwtAuthGuard, TenantUserGuard)
export class TenantController {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  @Get('settings')
  async getSettings(@CurrentUser() user: AuthPrincipal) {
    const settings = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [row] = await tx.select().from(tenantSettings).limit(1);
      return row;
    });
    return ok(settings);
  }

  @Patch('settings')
  @UseGuards(TenantAdminGuard)
  async updateSettings(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodValidationPipe(UpdateTenantSettingsDtoSchema)) body: UpdateTenantSettingsDto,
  ) {
    const updated = await this.db.withTenant(user.tenantId!, async (tx) => {
      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (body.timezone) patch.timezone = body.timezone;
      if (body.rateLimitCeiling) patch.rateLimitCeiling = body.rateLimitCeiling;
      if (body.rotateWebhookSecret) patch.webhookSigningSecret = generateOpaqueToken('tsec');

      const [row] = await tx
        .update(tenantSettings)
        .set(patch)
        .where(eq(tenantSettings.tenantId, user.tenantId!))
        .returning();

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'TENANT_SETTINGS_UPDATED',
        resourceType: 'tenant_settings',
        resourceId: row!.id,
        metadata: { rotatedSecret: Boolean(body.rotateWebhookSecret) },
      });

      return row;
    });
    return ok(updated, 'Tenant settings updated');
  }

  @Get('users')
  async listUsers(@CurrentUser() user: AuthPrincipal) {
    const rows = await this.db.withTenant(user.tenantId!, async (tx) =>
      tx
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt)),
    );
    return ok(rows);
  }

  @Post('users')
  @UseGuards(TenantAdminGuard)
  async createUser(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodValidationPipe(CreateUserDtoSchema)) body: CreateUserDto,
  ) {
    const passwordHash = await argon2.hash(body.password);
    const created = await this.db.withTenant(user.tenantId!, async (tx) => {
      const existing = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, body.email))
        .limit(1);

      if (existing.length > 0) {
        throw new BadRequestException('A user with this email already exists in this tenant');
      }

      const [newUser] = await tx
        .insert(users)
        .values({
          tenantId: user.tenantId!,
          email: body.email,
          name: body.name,
          passwordHash,
          role: body.role,
        })
        .returning({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          isActive: users.isActive,
        });

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'USER_CREATED',
        resourceType: 'user',
        resourceId: newUser!.id,
        metadata: { email: body.email, role: body.role },
      });

      return newUser;
    });
    return ok(created, 'User created');
  }

  @Patch('users/:id/deactivate')
  @UseGuards(TenantAdminGuard)
  async deactivateUser(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    if (id === user.userId) {
      throw new BadRequestException('Cannot deactivate your own account');
    }
    const updated = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [row] = await tx
        .update(users)
        .set({ isActive: false, updatedAt: new Date() })
        .where(eq(users.id, id))
        .returning({ id: users.id, email: users.email, isActive: users.isActive });

      if (!row) throw new NotFoundException('User not found');

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'USER_DEACTIVATED',
        resourceType: 'user',
        resourceId: row.id,
      });

      return row;
    });
    return ok(updated, 'User deactivated');
  }

  @Get('audit-logs')
  async getAuditLogs(
    @CurrentUser() user: AuthPrincipal,
    @Query('action') action?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') pageParam?: string,
    @Query('limit') limitParam?: string,
  ) {
    const page = Math.max(1, Number.parseInt(pageParam ?? '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(limitParam ?? '20', 10) || 20));
    const offset = (page - 1) * limit;

    const conditions: SQL[] = [];
    if (action) conditions.push(eq(auditLogs.action, action));
    if (from) {
      const fromDate = new Date(`${from}T00:00:00.000Z`);
      if (!Number.isNaN(fromDate.getTime())) conditions.push(gte(auditLogs.createdAt, fromDate));
    }
    if (to) {
      const toDate = new Date(`${to}T23:59:59.999Z`);
      if (!Number.isNaN(toDate.getTime())) conditions.push(lte(auditLogs.createdAt, toDate));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const result = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [totalRow] = await tx
        .select({ total: count() })
        .from(auditLogs)
        .where(whereClause);
      const items = await tx
        .select({
          id: auditLogs.id,
          tenantId: auditLogs.tenantId,
          actorUserId: auditLogs.actorUserId,
          actorName: users.name,
          actorEmail: users.email,
          action: auditLogs.action,
          resourceType: auditLogs.resourceType,
          resourceId: auditLogs.resourceId,
          metadataJson: auditLogs.metadataJson,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorUserId, users.id))
        .where(whereClause)
        .orderBy(desc(auditLogs.createdAt))
        .limit(limit)
        .offset(offset);

      const total = Number(totalRow?.total ?? 0);
      return {
        items,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      };
    });
    return ok(result);
  }
}
