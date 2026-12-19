import { createPostgresBackend, withBackend, type Job } from 'bullmq';

export const WORKFLOW_QUEUE_NAME = 'flowforge-workflow-runs';

export type WorkflowJobPayload =
  | {
      type: 'START_RUN';
      tenantId: string;
      runId: string;
    }
  | {
      type: 'RESUME_RUN';
      tenantId: string;
      runId: string;
      taskNodeId: string;
      action: 'complete' | 'reject';
      taskOutput: Record<string, unknown>;
    };

const { Queue: PgQueue, Worker: PgWorker, QueueEvents: PgQueueEvents } =
  withBackend(createPostgresBackend);

/**
 * Neon's PgBouncer pooler (`-pooler.` host) rejects startup `search_path` options
 * used by BullMQ's Postgres backend. Convert pooled Neon URLs to direct endpoints.
 */
function toDirectPostgresUrl(connectionString: string): string {
  try {
    const parsed = new URL(connectionString);
    if (parsed.hostname.includes('-pooler.') && parsed.hostname.endsWith('.neon.tech')) {
      parsed.hostname = parsed.hostname.replace('-pooler.', '.');
      return parsed.toString();
    }
  } catch {
    // Fall back to original string if not a standard URL
  }
  return connectionString;
}

export type WorkflowQueue = InstanceType<typeof PgQueue<WorkflowJobPayload>>;
export type WorkflowWorker = InstanceType<typeof PgWorker<WorkflowJobPayload>>;
export type WorkflowQueueEvents = InstanceType<typeof PgQueueEvents>;

export function createWorkflowQueue(connectionString: string): WorkflowQueue {
  return new PgQueue<WorkflowJobPayload>(WORKFLOW_QUEUE_NAME, {
    connection: { connectionString: toDirectPostgresUrl(connectionString), migrate: true },
  });
}

export function createWorkflowWorker(
  connectionString: string,
  processor: (job: Job<WorkflowJobPayload>) => Promise<void>,
  concurrency = 5,
): WorkflowWorker {
  return new PgWorker<WorkflowJobPayload>(WORKFLOW_QUEUE_NAME, processor, {
    connection: { connectionString: toDirectPostgresUrl(connectionString), migrate: true },
    concurrency,
  });
}

export function createWorkflowQueueEvents(connectionString: string): WorkflowQueueEvents {
  return new PgQueueEvents(WORKFLOW_QUEUE_NAME, {
    connection: { connectionString: toDirectPostgresUrl(connectionString), migrate: true },
  });
}
