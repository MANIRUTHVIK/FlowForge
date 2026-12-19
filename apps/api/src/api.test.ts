import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signWebhookPayload, verifyWebhookSignature } from '@flowforge/shared';
import { AuthController } from './modules/auth.controller.js';
import { AdminTenantsController } from './modules/admin-tenants.controller.js';
import { DbService } from './common/db.service.js';
import { signAuthToken } from './common/auth.guards.js';

describe('API Auth & Guards Integration (Supertest)', () => {
  let app: INestApplication;

  const mockDb = {
    adminDb: {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ status: 'ACTIVE' }],
          }),
          orderBy: async () => [],
        }),
      }),
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController, AdminTenantsController],
      providers: [{ provide: DbService, useValue: mockDb }],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects unauthenticated requests to /api/v1/auth/me with 401', async () => {
    await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
  });

  it('allows valid tenant JWT on /api/v1/auth/me and blocks it on /api/v1/admin/tenants with 403', async () => {
    const token = signAuthToken({
      kind: 'tenant_user',
      userId: '11111111-1111-1111-1111-111111111111',
      email: 'admin@acme.test',
      tenantId: '22222222-2222-2222-2222-222222222222',
      role: 'TENANT_ADMIN',
    });

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(meRes.body.success).toBe(true);
    expect(meRes.body.data.tenantId).toBe('22222222-2222-2222-2222-222222222222');

    await request(app.getHttpServer())
      .get('/api/v1/admin/tenants')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('allows Super Admin JWT on /api/v1/admin/tenants', async () => {
    const token = signAuthToken({
      kind: 'super_admin',
      userId: '99999999-9999-9999-9999-999999999999',
      email: 'superadmin@flowforge.local',
    });

    const res = await request(app.getHttpServer())
      .get('/api/v1/admin/tenants')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body.success).toBe(true);
  });

  it('verifies HMAC-SHA256 X-Webhook-Signature in constant time', () => {
    const payload = JSON.stringify({ orderId: 'ORD-1', amount: 500 });
    const secret = 'whsec_test_secret_123';
    const sig = signWebhookPayload(payload, secret);

    expect(verifyWebhookSignature(payload, secret, sig)).toBe(true);
    expect(verifyWebhookSignature(payload, secret, `sha256=${sig}`)).toBe(true);
    expect(verifyWebhookSignature(payload, secret, 'tampered')).toBe(false);
    expect(verifyWebhookSignature(payload, 'wrong_secret', sig)).toBe(false);
  });
});
