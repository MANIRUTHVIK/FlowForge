import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { and, asc, desc, eq, gte, lte, type SQL } from 'drizzle-orm';
import { nodeRuns, notifications, tasks, workflowRuns, workflows } from '@flowforge/database';
import { ok } from '@flowforge/shared';
import {
  CurrentUser,
  JwtAuthGuard,
  TenantAdminGuard,
  TenantUserGuard,
  type AuthPrincipal,
} from '../common/auth.guards.js';
import { DbService } from '../common/db.service.js';

@Controller('api/v1/runs')
@UseGuards(JwtAuthGuard, TenantUserGuard)
export class RunsController {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  @Get()
  async list(
    @CurrentUser() user: AuthPrincipal,
    @Query('workflowId') workflowId?: string,
    @Query('status') status?: string,
  ) {
    const conditions: SQL[] = [];
    if (workflowId) conditions.push(eq(workflowRuns.workflowId, workflowId));
    if (status) conditions.push(eq(workflowRuns.status, status as never));
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await this.db.withTenant(user.tenantId!, async (tx) =>
      tx
        .select()
        .from(workflowRuns)
        .where(whereClause)
        .orderBy(desc(workflowRuns.createdAt))
        .limit(50),
    );
    return ok(rows);
  }

  @Get('stream')
  async streamRuns(
    @CurrentUser() user: AuthPrincipal,
    @Query('runId') runId: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const getSnapshotSig = async (): Promise<string> => {
      return this.db.withTenant(user.tenantId!, async (tx) => {
        if (runId) {
          const [run] = await tx
            .select({ id: workflowRuns.id, status: workflowRuns.status, completedAt: workflowRuns.completedAt })
            .from(workflowRuns)
            .where(eq(workflowRuns.id, runId))
            .limit(1);
          const steps = await tx
            .select({ id: nodeRuns.id, status: nodeRuns.status, attempt: nodeRuns.attempt })
            .from(nodeRuns)
            .where(eq(nodeRuns.workflowRunId, runId))
            .orderBy(asc(nodeRuns.startedAt));
          return JSON.stringify({ run, steps });
        }
        const rows = await tx
          .select({ id: workflowRuns.id, status: workflowRuns.status, completedAt: workflowRuns.completedAt })
          .from(workflowRuns)
          .orderBy(desc(workflowRuns.createdAt))
          .limit(30);
        return JSON.stringify(rows);
      });
    };

    let lastSig = '';
    try {
      lastSig = await getSnapshotSig();
    } catch {
      // ignore initial error
    }

    let ticks = 0;
    const timer = setInterval(async () => {
      if (res.writableEnded) return;
      ticks += 1;
      try {
        const sig = await getSnapshotSig();
        if (sig !== lastSig) {
          lastSig = sig;
          res.write(`data: ${JSON.stringify({ type: 'runs_updated', runId: runId ?? null })}\n\n`);
        } else if (ticks % 10 === 0) {
          res.write(': heartbeat\n\n');
        }
      } catch {
        // ignore transient poll error
      }
    }, 1500);

    req.on('close', () => {
      clearInterval(timer);
      if (!res.writableEnded) res.end();
    });
  }

  @Get('metrics')
  async getMetrics(
    @CurrentUser() user: AuthPrincipal,
    @Query('days') daysParam?: string,
    @Query('from') fromParam?: string,
    @Query('to') toParam?: string,
  ) {
    const days = Math.min(90, Math.max(1, Number.parseInt(daysParam ?? '7', 10) || 7));
    const now = new Date();
    const toDate = toParam ? new Date(`${toParam}T23:59:59.999Z`) : now;
    const fromDate = fromParam
      ? new Date(`${fromParam}T00:00:00.000Z`)
      : new Date(Date.UTC(toDate.getUTCFullYear(), toDate.getUTCMonth(), toDate.getUTCDate() - (days - 1), 0, 0, 0));

    const result = await this.db.withTenant(user.tenantId!, async (tx) => {
      const runRows = await tx
        .select({
          id: workflowRuns.id,
          workflowId: workflowRuns.workflowId,
          workflowName: workflows.name,
          status: workflowRuns.status,
          createdAt: workflowRuns.createdAt,
        })
        .from(workflowRuns)
        .innerJoin(workflows, eq(workflows.id, workflowRuns.workflowId))
        .where(and(gte(workflowRuns.createdAt, fromDate), lte(workflowRuns.createdAt, toDate)));

      const taskRows = await tx
        .select({ status: tasks.status })
        .from(tasks)
        .where(and(gte(tasks.createdAt, fromDate), lte(tasks.createdAt, toDate)));

      const dailyMap = new Map<
        string,
        { date: string; total: number; completed: number; failed: number; paused: number }
      >();

      const cursor = new Date(Date.UTC(fromDate.getUTCFullYear(), fromDate.getUTCMonth(), fromDate.getUTCDate()));
      const endDay = new Date(Date.UTC(toDate.getUTCFullYear(), toDate.getUTCMonth(), toDate.getUTCDate()));
      while (cursor <= endDay) {
        const key = cursor.toISOString().slice(0, 10);
        dailyMap.set(key, { date: key, total: 0, completed: 0, failed: 0, paused: 0 });
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }

      const workflowMap = new Map<
        string,
        { workflowId: string; workflowName: string; total: number; completed: number; failed: number; paused: number }
      >();

      let completedRuns = 0;
      let failedRuns = 0;
      let pausedRuns = 0;
      let activeRuns = 0;

      for (const r of runRows) {
        const dateKey = r.createdAt.toISOString().slice(0, 10);
        const dayEntry = dailyMap.get(dateKey);
        if (dayEntry) {
          dayEntry.total += 1;
          if (r.status === 'COMPLETED') dayEntry.completed += 1;
          else if (r.status === 'FAILED') dayEntry.failed += 1;
          else if (r.status === 'WAITING_FOR_TASK') dayEntry.paused += 1;
        }

        const wfEntry = workflowMap.get(r.workflowId) ?? {
          workflowId: r.workflowId,
          workflowName: r.workflowName,
          total: 0,
          completed: 0,
          failed: 0,
          paused: 0,
        };
        wfEntry.total += 1;
        if (r.status === 'COMPLETED') {
          wfEntry.completed += 1;
          completedRuns += 1;
        } else if (r.status === 'FAILED') {
          wfEntry.failed += 1;
          failedRuns += 1;
        } else if (r.status === 'WAITING_FOR_TASK') {
          wfEntry.paused += 1;
          pausedRuns += 1;
        } else {
          activeRuns += 1;
        }
        workflowMap.set(r.workflowId, wfEntry);
      }

      const totalRuns = runRows.length;
      const finishedRuns = completedRuns + failedRuns;
      const successRate = finishedRuns > 0 ? Math.round((completedRuns / finishedRuns) * 100) : 0;

      const pendingTasks = taskRows.filter((t) => t.status === 'PENDING').length;
      const completedTasks = taskRows.filter((t) => t.status === 'COMPLETED').length;
      const rejectedTasks = taskRows.filter((t) => t.status === 'REJECTED').length;

      return {
        summary: {
          totalRuns,
          completedRuns,
          failedRuns,
          pausedRuns,
          activeRuns,
          successRate,
          totalTasks: taskRows.length,
          pendingTasks,
          completedTasks,
          rejectedTasks,
        },
        dailyRuns: Array.from(dailyMap.values()),
        byWorkflow: Array.from(workflowMap.values()).sort((a, b) => b.total - a.total),
      };
    });

    return ok(result);
  }

  @Get(':id')
  async getOne(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const result = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [run] = await tx
        .select()
        .from(workflowRuns)
        .where(eq(workflowRuns.id, id))
        .limit(1);

      if (!run) throw new NotFoundException('Workflow run not found');

      const steps = await tx
        .select()
        .from(nodeRuns)
        .where(eq(nodeRuns.workflowRunId, id))
        .orderBy(asc(nodeRuns.startedAt));

      return { run, nodeRuns: steps };
    });
    return ok(result);
  }

  @Post(':id/cancel')
  @UseGuards(TenantAdminGuard)
  async cancel(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const updated = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [run] = await tx
        .select()
        .from(workflowRuns)
        .where(eq(workflowRuns.id, id))
        .limit(1);

      if (!run) throw new NotFoundException('Workflow run not found');
      if (run.status === 'COMPLETED' || run.status === 'FAILED' || run.status === 'CANCELLED') {
        throw new BadRequestException(`Cannot cancel a run with status ${run.status}`);
      }

      const [cancelled] = await tx
        .update(workflowRuns)
        .set({
          status: 'CANCELLED',
          errorMessage: 'Cancelled by tenant admin',
          completedAt: new Date(),
        })
        .where(eq(workflowRuns.id, id))
        .returning();

      const pendingTasks = await tx
        .update(tasks)
        .set({
          status: 'REJECTED',
          comment: 'Workflow run cancelled',
          actedByUserId: user.userId,
          actedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(tasks.workflowRunId, id), eq(tasks.status, 'PENDING')))
        .returning({ id: tasks.id });

      for (const t of pendingTasks) {
        await tx
          .update(notifications)
          .set({ isRead: true })
          .where(and(eq(notifications.taskId, t.id), eq(notifications.isRead, false)));
      }

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'WORKFLOW_RUN_CANCELLED',
        resourceType: 'workflow_run',
        resourceId: id,
      });

      return cancelled!;
    });

    return ok(updated, 'Workflow run cancelled');
  }
}
