import { eq } from 'drizzle-orm';
import {
  createDbPool,
  nodeRuns,
  notifications,
  tasks,
  withTenantContext,
  workflowRuns,
  type Database,
} from '@flowforge/database';
import type { EnginePersistenceAdapter, ExecutionContext, NodeRunRecord } from '@flowforge/workflow-engine';

export function createDrizzleEngineAdapter(db: Database, tenantId: string): EnginePersistenceAdapter {
  return {
    async recordNodeRun(runId: string, record: NodeRunRecord): Promise<void> {
      await withTenantContext(db, tenantId, async (tx) => {
        await tx.insert(nodeRuns).values({
          tenantId,
          workflowRunId: runId,
          nodeId: record.nodeId,
          nodeType: record.nodeType,
          status: record.status,
          inputJson: record.input,
          outputJson: record.output,
          attempt: record.attempt,
          errorMessage: record.errorMessage ?? null,
          completedAt: record.status === 'PAUSED' ? null : new Date(),
        });
      });
    },

    async saveCheckpoint(
      runId: string,
      state: {
        status: 'RUNNING' | 'WAITING_FOR_TASK' | 'COMPLETED' | 'FAILED';
        currentNodeId: string | null;
        context: ExecutionContext;
        output?: Record<string, unknown>;
        errorMessage?: string;
      },
    ): Promise<void> {
      await withTenantContext(db, tenantId, async (tx) => {
        const isTerminal = state.status === 'COMPLETED' || state.status === 'FAILED';
        await tx
          .update(workflowRuns)
          .set({
            status: state.status,
            currentNodeId: state.currentNodeId,
            contextJson: state.context as unknown as Record<string, unknown>,
            ...(state.output !== undefined ? { outputJson: state.output } : {}),
            ...(state.errorMessage !== undefined ? { errorMessage: state.errorMessage } : {}),
            ...(state.status === 'RUNNING' ? { startedAt: new Date() } : {}),
            ...(isTerminal ? { completedAt: new Date() } : {}),
          })
          .where(eq(workflowRuns.id, runId));
      });
    },

    async createTaskAndPause(params: {
      runId: string;
      nodeId: string;
      taskTypeId: string;
      assigneeUserId: string;
      title: string;
      description?: string;
    }): Promise<{ taskId: string }> {
      return withTenantContext(db, tenantId, async (tx) => {
        const [createdTask] = await tx
          .insert(tasks)
          .values({
            tenantId,
            workflowRunId: params.runId,
            nodeId: params.nodeId,
            taskTypeId: params.taskTypeId,
            assigneeUserId: params.assigneeUserId,
            title: params.title,
            description: params.description ?? null,
            status: 'PENDING',
          })
          .returning();

        await tx.insert(notifications).values({
          tenantId,
          userId: params.assigneeUserId,
          taskId: createdTask!.id,
          title: `New Task Assigned: ${params.title}`,
          message: params.description ?? 'A workflow execution is waiting for your action.',
          link: `/dashboard/tasks/${createdTask!.id}`,
        });

        return { taskId: createdTask!.id };
      });
    },
  };
}

export { createDbPool };
