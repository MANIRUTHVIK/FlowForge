import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { eq } from 'drizzle-orm';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../../../.env') });
config();
import { createWorkflowWorker, type WorkflowJobPayload } from '@flowforge/queue';
import { createLogger } from '@flowforge/shared';
import { WorkflowEngine, type ExecutionContext } from '@flowforge/workflow-engine';
import { withTenantContext, workflowRuns, workflowVersions } from '@flowforge/database';
import { createDbPool, createDrizzleEngineAdapter } from './adapter.js';

const logger = createLogger('flowforge-worker');

async function bootstrap() {
  const appDbUrl = process.env.DATABASE_URL ?? process.env.DATABASE_ADMIN_URL;
  const queueDbUrl = process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;

  if (!appDbUrl || !queueDbUrl) {
    throw new Error('DATABASE_URL and DATABASE_ADMIN_URL must be configured');
  }

  const { pool, db } = createDbPool(appDbUrl);

  const worker = createWorkflowWorker(queueDbUrl, async (job) => {
    const data: WorkflowJobPayload = job.data;
    const log = logger.child({ jobId: job.id, type: data.type, tenantId: data.tenantId, runId: data.runId });

    log.info('Processing workflow job');

    const { run, version } = await withTenantContext(db, data.tenantId, async (tx) => {
      const [foundRun] = await tx
        .select()
        .from(workflowRuns)
        .where(eq(workflowRuns.id, data.runId))
        .limit(1);

      if (!foundRun) {
        throw new Error(`WorkflowRun ${data.runId} not found for tenant ${data.tenantId}`);
      }

      const [foundVersion] = await tx
        .select()
        .from(workflowVersions)
        .where(eq(workflowVersions.id, foundRun.workflowVersionId))
        .limit(1);

      if (!foundVersion) {
        throw new Error(`WorkflowVersion ${foundRun.workflowVersionId} not found`);
      }

      return { run: foundRun, version: foundVersion };
    });

    const adapter = createDrizzleEngineAdapter(db, data.tenantId);
    const engine = new WorkflowEngine(adapter);

    if (data.type === 'START_RUN') {
      const result = await engine.startRun(run.id, version.graphJson, run.triggerPayload);
      log.info({ status: result.status }, 'Workflow run step finished');
      return;
    }

    if (data.type === 'RESUME_RUN') {
      const checkpoint = run.contextJson as unknown as ExecutionContext;
      const result = await engine.resumeFromTask(
        run.id,
        version.graphJson,
        checkpoint,
        data.taskNodeId,
        data.action,
        data.taskOutput,
      );
      log.info({ status: result.status }, 'Workflow run resumed and finished');
    }
  });

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err: err.message }, 'Workflow job failed');
  });

  logger.info('FlowForge Worker started and listening on BullMQ PostgreSQL queue');

  const shutdown = async () => {
    logger.info('Shutting down worker...');
    await worker.close();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  logger.error({ err }, 'Worker bootstrap failed');
  process.exit(1);
});
