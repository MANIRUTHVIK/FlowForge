import { Injectable, OnModuleDestroy } from '@nestjs/common';
import {
  createWorkflowQueue,
  createWorkflowQueueEvents,
  type WorkflowJobPayload,
  type WorkflowQueue,
  type WorkflowQueueEvents,
} from '@flowforge/queue';

@Injectable()
export class QueueService implements OnModuleDestroy {
  readonly queue: WorkflowQueue;
  readonly queueEvents: WorkflowQueueEvents;

  constructor() {
    const conn = process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;
    if (!conn) {
      throw new Error('DATABASE_ADMIN_URL or DATABASE_URL must be configured for BullMQ');
    }
    this.queue = createWorkflowQueue(conn);
    this.queueEvents = createWorkflowQueueEvents(conn);
  }

  async enqueueRun(payload: WorkflowJobPayload): Promise<string> {
    const job = await this.queue.add(payload.type, payload, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: 100,
      removeOnFail: 200,
    });
    return job.id ?? '';
  }

  async onModuleDestroy() {
    await Promise.all([this.queue.close(), this.queueEvents.close()]);
  }
}
