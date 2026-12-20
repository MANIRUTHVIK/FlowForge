import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { and, desc, eq, type SQL } from 'drizzle-orm';
import {
  CompleteTaskDtoSchema,
  ReassignTaskDtoSchema,
  type CompleteTaskDto,
  type ReassignTaskDto,
} from '@flowforge/contracts';
import { notifications, taskTypes, tasks, users, workflowRuns, workflows } from '@flowforge/database';
import { ok } from '@flowforge/shared';
import {
  CurrentUser,
  JwtAuthGuard,
  TenantAdminGuard,
  TenantUserGuard,
  type AuthPrincipal,
} from '../common/auth.guards.js';
import { DbService } from '../common/db.service.js';
import { QueueService } from '../common/queue.service.js';
import { StorageService } from '../common/storage.service.js';
import { ZodValidationPipe } from '../common/zod.pipe.js';

@Controller('api/v1/tasks')
@UseGuards(JwtAuthGuard, TenantUserGuard)
export class TasksController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(QueueService) private readonly queue: QueueService,
    @Inject(StorageService) private readonly storage: StorageService,
  ) {}

  @Get()
  async list(
    @CurrentUser() user: AuthPrincipal,
    @Query('workflowId') workflowId?: string,
    @Query('status') status?: string,
    @Query('scope') scope?: string,
  ) {
    const conditions: SQL[] = [];
    if (user.role !== 'TENANT_ADMIN' || scope === 'mine') {
      conditions.push(eq(tasks.assigneeUserId, user.userId));
    }
    if (workflowId) conditions.push(eq(workflowRuns.workflowId, workflowId));
    if (status) conditions.push(eq(tasks.status, status as never));
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await this.db.withTenant(user.tenantId!, async (tx) =>
      tx
        .select({
          id: tasks.id,
          tenantId: tasks.tenantId,
          workflowRunId: tasks.workflowRunId,
          nodeId: tasks.nodeId,
          taskTypeId: tasks.taskTypeId,
          assigneeUserId: tasks.assigneeUserId,
          assigneeName: users.name,
          title: tasks.title,
          description: tasks.description,
          status: tasks.status,
          formDataJson: tasks.formDataJson,
          comment: tasks.comment,
          createdAt: tasks.createdAt,
          updatedAt: tasks.updatedAt,
          workflowId: workflowRuns.workflowId,
          workflowName: workflows.name,
        })
        .from(tasks)
        .innerJoin(workflowRuns, eq(workflowRuns.id, tasks.workflowRunId))
        .innerJoin(workflows, eq(workflows.id, workflowRuns.workflowId))
        .leftJoin(users, eq(users.id, tasks.assigneeUserId))
        .where(whereClause)
        .orderBy(desc(tasks.createdAt))
        .limit(100),
    );
    return ok(rows);
  }

  @Get(':id')
  async getOne(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const result = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [task] = await tx.select().from(tasks).where(eq(tasks.id, id)).limit(1);
      if (!task) throw new NotFoundException('Task not found');

      const [taskType] = await tx
        .select()
        .from(taskTypes)
        .where(eq(taskTypes.id, task.taskTypeId))
        .limit(1);

      return { task, taskType };
    });
    return ok(result);
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  async uploadFile(
    @CurrentUser() user: AuthPrincipal,
    @UploadedFile() file: { originalname: string; buffer: Buffer; mimetype: string; size: number },
  ) {
    if (!file) {
      throw new BadRequestException('No file uploaded');
    }
    const uploaded = await this.storage.uploadTaskFile(user.tenantId!, file);
    return ok(uploaded, 'File uploaded');
  }

  @Post(':id/act')
  async actOnTask(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(CompleteTaskDtoSchema)) body: CompleteTaskDto,
  ) {
    const result = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [task] = await tx.select().from(tasks).where(eq(tasks.id, id)).limit(1);
      if (!task) throw new NotFoundException('Task not found');
      if (task.status !== 'PENDING') {
        throw new BadRequestException(`Task is already ${task.status}`);
      }
      if (task.assigneeUserId !== user.userId && user.role !== 'TENANT_ADMIN') {
        throw new ForbiddenException('Only the assigned user or a Tenant Admin can act on this task');
      }

      // Validate required fields from TaskType schema when completing
      if (body.action === 'complete') {
        const [taskType] = await tx
          .select()
          .from(taskTypes)
          .where(eq(taskTypes.id, task.taskTypeId))
          .limit(1);

        if (taskType) {
          for (const field of taskType.fieldsJson) {
            if (field.required) {
              const val = body.formData[field.name];
              if (val === undefined || val === null || val === '') {
                throw new BadRequestException(`Missing required field: ${field.label}`);
              }
            }
          }
        }
      }

      const nextStatus = body.action === 'complete' ? 'COMPLETED' : 'REJECTED';
      const [updated] = await tx
        .update(tasks)
        .set({
          status: nextStatus,
          formDataJson: body.formData,
          comment: body.comment ?? null,
          actedByUserId: user.userId,
          actedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(tasks.id, id))
        .returning();

      await tx
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.link, `/dashboard/tasks/${id}`), eq(notifications.isRead, false)));

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: body.action === 'complete' ? 'TASK_COMPLETED' : 'TASK_REJECTED',
        resourceType: 'task',
        resourceId: id,
        metadata: { workflowRunId: task.workflowRunId },
      });

      return updated!;
    });

    // Enqueue resume job on BullMQ
    await this.queue.enqueueRun({
      type: 'RESUME_RUN',
      tenantId: user.tenantId!,
      runId: result.workflowRunId,
      taskNodeId: result.nodeId,
      action: body.action,
      taskOutput: {
        taskId: result.id,
        formData: result.formDataJson ?? {},
        comment: result.comment,
      },
    });

    return ok(result, `Task ${body.action === 'complete' ? 'completed' : 'rejected'} and workflow resumed`);
  }

  @Post(':id/reassign')
  @UseGuards(TenantAdminGuard)
  async reassign(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(ReassignTaskDtoSchema)) body: ReassignTaskDto,
  ) {
    const updated = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [task] = await tx.select().from(tasks).where(eq(tasks.id, id)).limit(1);
      if (!task) throw new NotFoundException('Task not found');
      if (task.status !== 'PENDING') {
        throw new BadRequestException('Only PENDING tasks can be reassigned');
      }

      const [targetUser] = await tx
        .select()
        .from(users)
        .where(and(eq(users.id, body.newAssigneeUserId), eq(users.isActive, true)))
        .limit(1);

      if (!targetUser) {
        throw new BadRequestException('Target assignee must be an active user in this tenant');
      }

      const [row] = await tx
        .update(tasks)
        .set({ assigneeUserId: targetUser.id, updatedAt: new Date() })
        .where(eq(tasks.id, id))
        .returning();

      await tx.insert(notifications).values({
        tenantId: user.tenantId!,
        userId: targetUser.id,
        taskId: row!.id,
        title: `Task Reassigned: ${row!.title}`,
        message: 'A tenant admin reassigned this task to you.',
        link: `/dashboard/tasks/${row!.id}`,
      });

      await tx
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.link, `/dashboard/tasks/${id}`), eq(notifications.isRead, false)));

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'TASK_REASSIGNED',
        resourceType: 'task',
        resourceId: id,
        metadata: { newAssigneeUserId: targetUser.id },
      });

      return row;
    });

    return ok(updated, 'Task reassigned');
  }
}
