import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { Request } from 'express';
import { idempotencyKeys, workflowRuns } from '@flowforge/database';
import { ok, verifyWebhookSignature } from '@flowforge/shared';
import { DbService } from '../common/db.service.js';
import { QueueService } from '../common/queue.service.js';
import { RedisService } from '../common/redis.service.js';

interface ResolvedWebhookRow {
  tenant_id: string;
  workflow_id: string;
  tenant_status: string;
  workflow_status: string;
  webhook_signing_secret: string;
  tenant_webhook_signing_secret: string;
  published_version_id: string | null;
  rate_limit_ceiling: number;
}

@Controller('api/v1/webhooks')
export class TriggersController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(QueueService) private readonly queue: QueueService,
  ) {}

  @Post(':webhookToken')
  @HttpCode(HttpStatus.ACCEPTED)
  async trigger(
    @Param('webhookToken') webhookToken: string,
    @Query('mode') mode = 'async',
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Headers('x-webhook-signature') signatureHeader: string | undefined,
    @Body() payload: Record<string, unknown>,
    @Req() req: Request & { rawBody?: Buffer },
  ) {
    // 1. Resolve opaque webhookToken -> (tenantId, workflowId, secrets, status)
    const resolvedResult = await this.db.appDb.execute(
      sql`SELECT * FROM resolve_webhook_token(${webhookToken})`,
    );
    const meta = (resolvedResult.rows?.[0] as unknown as ResolvedWebhookRow | undefined) ?? undefined;

    if (!meta) {
      throw new NotFoundException('Invalid webhook token');
    }
    if (meta.tenant_status === 'SUSPENDED') {
      throw new HttpException('Tenant is suspended', HttpStatus.FORBIDDEN);
    }
    if (meta.workflow_status !== 'ACTIVE' || !meta.published_version_id) {
      throw new BadRequestException('Workflow is archived or has no published version');
    }

    // 2. Strictly require & verify X-Webhook-Signature (against workflow secret or tenant secret)
    if (!signatureHeader) {
      throw new UnauthorizedException('Missing X-Webhook-Signature header');
    }
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(payload ?? {}));
    const validWorkflowSig = verifyWebhookSignature(
      raw,
      meta.webhook_signing_secret,
      signatureHeader,
    );
    const validTenantSig = verifyWebhookSignature(
      raw,
      meta.tenant_webhook_signing_secret,
      signatureHeader,
    );
    if (!validWorkflowSig && !validTenantSig) {
      throw new UnauthorizedException('Invalid X-Webhook-Signature');
    }

    // 3. Enforce per-tenant rate limit
    const rate = await this.redis.checkRateLimit(meta.tenant_id, meta.rate_limit_ceiling);
    if (!rate.allowed) {
      throw new HttpException(
        { success: false, error: 'Rate limit exceeded', message: '429 Too Many Requests' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // 4. Idempotency key deduplication & WorkflowRun creation inside RLS transaction
    const safePayload = payload && typeof payload === 'object' ? payload : {};
    const { run, deduplicated } = await this.db.withTenant(meta.tenant_id, async (tx) => {
      if (idempotencyKey) {
        const [existingKey] = await tx
          .select()
          .from(idempotencyKeys)
          .where(
            and(
              eq(idempotencyKeys.workflowId, meta.workflow_id),
              eq(idempotencyKeys.key, idempotencyKey),
            ),
          )
          .limit(1);

        if (existingKey) {
          const [existingRun] = await tx
            .select()
            .from(workflowRuns)
            .where(eq(workflowRuns.id, existingKey.workflowRunId))
            .limit(1);
          if (existingRun) {
            return { run: existingRun, deduplicated: true };
          }
        }
      }

      const [createdRun] = await tx
        .insert(workflowRuns)
        .values({
          tenantId: meta.tenant_id,
          workflowId: meta.workflow_id,
          workflowVersionId: meta.published_version_id!,
          status: 'QUEUED',
          triggerPayload: safePayload,
          contextJson: { trigger: { payload: safePayload }, nodes: {} },
        })
        .returning();

      if (idempotencyKey) {
        await tx.insert(idempotencyKeys).values({
          tenantId: meta.tenant_id,
          workflowId: meta.workflow_id,
          key: idempotencyKey,
          workflowRunId: createdRun!.id,
        });
      }

      await this.db.writeAuditLog(tx, {
        tenantId: meta.tenant_id,
        action: 'WORKFLOW_TRIGGERED',
        resourceType: 'workflow_run',
        resourceId: createdRun!.id,
        metadata: { workflowId: meta.workflow_id, mode, deduplicated: false },
      });

      return { run: createdRun!, deduplicated: false };
    });

    if (deduplicated) {
      return ok(
        {
          runId: run.id,
          status: run.status,
          output: run.outputJson,
          deduplicated: true,
        },
        'Deduplicated by Idempotency-Key',
      );
    }

    // 5. Enqueue job in BullMQ
    await this.queue.enqueueRun({
      type: 'START_RUN',
      tenantId: meta.tenant_id,
      runId: run.id,
    });

    // 6. Async mode returns immediately
    if (mode !== 'sync') {
      return ok({
        runId: run.id,
        status: run.status,
        statusUrl: `/api/v1/runs/${run.id}`,
      });
    }

    // 7. Sync mode polls briefly (up to 25s) until terminal state or WAITING_FOR_TASK
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      const latest = await this.db.withTenant(meta.tenant_id, async (tx) => {
        const [r] = await tx
          .select()
          .from(workflowRuns)
          .where(eq(workflowRuns.id, run.id))
          .limit(1);
        return r;
      });

      if (
        latest &&
        (latest.status === 'COMPLETED' ||
          latest.status === 'FAILED' ||
          latest.status === 'WAITING_FOR_TASK' ||
          latest.status === 'CANCELLED')
      ) {
        return ok({
          runId: latest.id,
          status: latest.status,
          output: latest.outputJson,
          errorMessage: latest.errorMessage,
        });
      }

      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    return ok({
      runId: run.id,
      status: 'RUNNING',
      statusUrl: `/api/v1/runs/${run.id}`,
      message: 'Sync wait timeout reached; poll statusUrl for final result.',
    });
  }
}
