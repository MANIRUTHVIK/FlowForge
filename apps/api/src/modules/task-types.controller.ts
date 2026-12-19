import {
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
import { desc, eq } from 'drizzle-orm';
import { CreateTaskTypeDtoSchema, type CreateTaskTypeDto } from '@flowforge/contracts';
import { taskTypes } from '@flowforge/database';
import { ok } from '@flowforge/shared';
import {
  CurrentUser,
  JwtAuthGuard,
  TenantAdminGuard,
  TenantUserGuard,
  type AuthPrincipal,
} from '../common/auth.guards.js';
import { DbService } from '../common/db.service.js';
import { ZodValidationPipe } from '../common/zod.pipe.js';

@Controller('api/v1/task-types')
@UseGuards(JwtAuthGuard, TenantUserGuard)
export class TaskTypesController {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  @Get()
  async list(@CurrentUser() user: AuthPrincipal) {
    const rows = await this.db.withTenant(user.tenantId!, async (tx) =>
      tx.select().from(taskTypes).orderBy(desc(taskTypes.createdAt)),
    );
    return ok(rows);
  }

  @Post()
  @UseGuards(TenantAdminGuard)
  async create(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodValidationPipe(CreateTaskTypeDtoSchema)) body: CreateTaskTypeDto,
  ) {
    const created = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [row] = await tx
        .insert(taskTypes)
        .values({
          tenantId: user.tenantId!,
          name: body.name,
          description: body.description ?? null,
          fieldsJson: body.fields,
        })
        .returning();

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'TASK_TYPE_CREATED',
        resourceType: 'task_type',
        resourceId: row!.id,
        metadata: { name: body.name },
      });

      return row;
    });
    return ok(created, 'Task type created');
  }

  @Patch(':id')
  @UseGuards(TenantAdminGuard)
  async update(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(CreateTaskTypeDtoSchema)) body: CreateTaskTypeDto,
  ) {
    const updated = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [row] = await tx
        .update(taskTypes)
        .set({
          name: body.name,
          description: body.description ?? null,
          fieldsJson: body.fields,
          updatedAt: new Date(),
        })
        .where(eq(taskTypes.id, id))
        .returning();

      if (!row) throw new NotFoundException('Task type not found');

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'TASK_TYPE_UPDATED',
        resourceType: 'task_type',
        resourceId: row.id,
      });

      return row;
    });
    return ok(updated, 'Task type updated');
  }

  @Delete(':id')
  @UseGuards(TenantAdminGuard)
  async remove(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const deleted = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [row] = await tx.delete(taskTypes).where(eq(taskTypes.id, id)).returning();
      if (!row) throw new NotFoundException('Task type not found');

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'TASK_TYPE_DELETED',
        resourceType: 'task_type',
        resourceId: row.id,
      });
      return row;
    });
    return ok({ deletedId: deleted.id });
  }
}
