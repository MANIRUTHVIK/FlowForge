import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signWebhookPayload } from '@flowforge/shared';
import { TriggersController } from './modules/triggers.controller.js';
import { RunsController } from './modules/runs.controller.js';
import { DbService } from './common/db.service.js';
import { RedisService } from './common/redis.service.js';
import { QueueService } from './common/queue.service.js';
import { signAuthToken } from './common/auth.guards.js';

describe('Webhook Triggers & Tenant Isolation E2E (Supertest)', () => {
  let app: INestApplication;

  const tenantA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const tenantB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const workflowSecret = 'whsec_wf_secret_e2e';
  const tenantSecret = 'whsec_tenant_secret_e2e';

  const runsStore: Array<{ id: string; tenantId: string; workflowId: string; status: string }> = [];
  let rateAllowed = true;

  const mockDb = {
    appDb: {
      execute: async (query: { queryChunks?: unknown[] }) => {
        const raw = JSON.stringify(query);
        if (raw.includes('tok_active')) {
          return {
            rows: [
              {
                tenant_id: tenantA,
                workflow_id: 'wf_active',
                tenant_status: 'ACTIVE',
                workflow_status: 'ACTIVE',
                webhook_signing_secret: workflowSecret,
                tenant_webhook_signing_secret: tenantSecret,
                published_version_id: 'ver_1',
                rate_limit_ceiling: 60,
              },
            ],
          };
        }
        if (raw.includes('tok_archived')) {
          return {
            rows: [
              {
                tenant_id: tenantA,
                workflow_id: 'wf_archived',
                tenant_status: 'ACTIVE',
                workflow_status: 'ARCHIVED',
                webhook_signing_secret: workflowSecret,
                tenant_webhook_signing_secret: tenantSecret,
                published_version_id: 'ver_1',
                rate_limit_ceiling: 60,
              },
            ],
          };
        }
        if (raw.includes('tok_suspended')) {
          return {
            rows: [
              {
                tenant_id: tenantA,
                workflow_id: 'wf_susp',
                tenant_status: 'SUSPENDED',
                workflow_status: 'ACTIVE',
                webhook_signing_secret: workflowSecret,
                tenant_webhook_signing_secret: tenantSecret,
                published_version_id: 'ver_1',
                rate_limit_ceiling: 60,
              },
            ],
          };
        }
        return { rows: [] };
      },
    },
    adminDb: {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ status: 'ACTIVE' }],
          }),
        }),
      }),
    },
    writeAuditLog: async () => undefined,
    withTenant: async (tenantId: string, fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: async () => runsStore.filter((r) => r.tenantId === tenantId),
              }),
            }),
          }),
        }),
        insert: () => ({
          values: (val: { workflowId?: string; status?: string }) => {
            const id = `run_${runsStore.length + 1}`;
            if (val.workflowId) {
              runsStore.push({
                id,
                tenantId,
                workflowId: val.workflowId,
                status: val.status ?? 'QUEUED',
              });
            }
            return {
              onConflictDoNothing: () => ({
                returning: async () => [{ key: 'idem_1' }],
              }),
              returning: async () => [{ id, status: 'QUEUED' }],
            };
          },
        }),
      };
      return fn(tx);
    },
  };

  const mockRedis = {
    checkRateLimit: async () => ({ allowed: rateAllowed, remaining: rateAllowed ? 59 : 0 }),
  };

  const mockQueue = {
    enqueueRun: async () => undefined,
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [TriggersController, RunsController],
      providers: [
        { provide: DbService, useValue: mockDb },
        { provide: RedisService, useValue: mockRedis },
        { provide: QueueService, useValue: mockQueue },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects missing X-Webhook-Signature with 401', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/tok_active')
      .send({ orderId: 'ORD-1' })
      .expect(401);
  });

  it('rejects invalid X-Webhook-Signature with 401', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/tok_active')
      .set('X-Webhook-Signature', 'bad_sig')
      .send({ orderId: 'ORD-1' })
      .expect(401);
  });

  it('rejects archived workflow triggers with 400', async () => {
    const body = JSON.stringify({ orderId: 'ORD-1' });
    const sig = signWebhookPayload(body, workflowSecret);
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/tok_archived')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', sig)
      .send(body)
      .expect(400);
  });

  it('rejects suspended tenant triggers with 403', async () => {
    const body = JSON.stringify({ orderId: 'ORD-1' });
    const sig = signWebhookPayload(body, workflowSecret);
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/tok_suspended')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', sig)
      .send(body)
      .expect(403);
  });

  it('accepts valid HMAC-signed trigger and isolates runs between Tenant A and Tenant B', async () => {
    const body = JSON.stringify({ orderId: 'ORD-2026', amount: 1500 });
    const sig = signWebhookPayload(body, workflowSecret);

    const triggerRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/tok_active')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', sig)
      .send(body)
      .expect(202);

    expect(triggerRes.body.success).toBe(true);
    expect(triggerRes.body.data.runId).toBeDefined();

    const tokenA = signAuthToken({
      kind: 'tenant_user',
      userId: 'user_a',
      email: 'admin@a.test',
      tenantId: tenantA,
      role: 'TENANT_ADMIN',
    });
    const tokenB = signAuthToken({
      kind: 'tenant_user',
      userId: 'user_b',
      email: 'admin@b.test',
      tenantId: tenantB,
      role: 'TENANT_ADMIN',
    });

    const runsA = await request(app.getHttpServer())
      .get('/api/v1/runs')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(runsA.body.data.length).toBe(1);

    const runsB = await request(app.getHttpServer())
      .get('/api/v1/runs')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);
    expect(runsB.body.data.length).toBe(0);
  });

  it('enforces per-tenant rate limit with 429', async () => {
    rateAllowed = false;
    const body = JSON.stringify({ orderId: 'ORD-LIMIT' });
    const sig = signWebhookPayload(body, workflowSecret);
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/tok_active')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', sig)
      .send(body)
      .expect(429);
    rateAllowed = true;
  });
});
