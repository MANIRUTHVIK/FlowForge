import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import argon2 from 'argon2';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../../../.env') });
config();
import { eq } from 'drizzle-orm';
import { generateOpaqueToken } from '@flowforge/shared';
import type { WorkflowGraph } from '@flowforge/contracts';
import { createDbPool } from './client.js';
import {
  auditLogs,
  platformAdmins,
  taskTypes,
  tenantSettings,
  tenants,
  users,
  workflowVersions,
  workflows,
} from './schema.js';

async function seed() {
  const connectionString = process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_ADMIN_URL or DATABASE_URL must be set');
  }

  const { pool, db } = createDbPool(connectionString);

  try {
    // 1. Seed single Platform Super Admin
    const superAdminEmail = process.env.SUPER_ADMIN_EMAIL ?? 'superadmin@flowforge.local';
    const superAdminPass = process.env.SUPER_ADMIN_PASSWORD ?? 'ChangeMeSuperAdmin123!';
    const existingAdmin = await db
      .select()
      .from(platformAdmins)
      .where(eq(platformAdmins.email, superAdminEmail))
      .limit(1);

    if (existingAdmin.length === 0) {
      await db.insert(platformAdmins).values({
        email: superAdminEmail,
        name: 'Platform Super Admin',
        passwordHash: await argon2.hash(superAdminPass),
      });
      console.log(`Seeded Platform Super Admin: ${superAdminEmail}`);
    }

    const demoPasswordHash = await argon2.hash('Password123!');

    // 2. Tenant 1: Acme Corp
    let [acme] = await db.select().from(tenants).where(eq(tenants.slug, 'acme-corp')).limit(1);
    if (!acme) {
      [acme] = await db
        .insert(tenants)
        .values({ name: 'Acme Corp', slug: 'acme-corp', status: 'ACTIVE' })
        .returning();

      await db.insert(tenantSettings).values({
        tenantId: acme!.id,
        timezone: 'Asia/Kolkata',
        webhookSigningSecret: generateOpaqueToken('tsec'),
        rateLimitCeiling: 120,
      });

      const [acmeAdmin, acmeReviewer] = await db
        .insert(users)
        .values([
          {
            tenantId: acme!.id,
            email: 'admin@acme.test',
            name: 'Alice Admin',
            passwordHash: demoPasswordHash,
            role: 'TENANT_ADMIN',
          },
          {
            tenantId: acme!.id,
            email: 'reviewer@acme.test',
            name: 'Bob Reviewer',
            passwordHash: demoPasswordHash,
            role: 'MEMBER',
          },
        ])
        .returning();

      const [kycTaskType] = await db
        .insert(taskTypes)
        .values({
          tenantId: acme!.id,
          name: 'High-Value Order Review',
          description: 'Manual compliance & fraud review for high-value orders',
          fieldsJson: [
            { name: 'risk_score', label: 'Risk Score (1-100)', type: 'number', required: true, defaultValue: 10 },
            {
              name: 'decision_reason',
              label: 'Decision Reason',
              type: 'single-select',
              required: true,
              options: ['Verified Customer', 'Suspicious Activity', 'Needs Follow-up'],
              defaultValue: 'Verified Customer',
            },
            {
              name: 'checks_completed',
              label: 'Checks Completed',
              type: 'multi-select',
              required: false,
              options: ['Billing Match', 'Phone Verified', 'Address Verified'],
            },
            { name: 'review_date', label: 'Review Date', type: 'date', required: true },
            { name: 'evidence_doc', label: 'Supporting Document', type: 'file_upload', required: false },
            { name: 'escalate_to', label: 'Escalation Contact', type: 'user_picker', required: false },
            { name: 'notes', label: 'Reviewer Notes', type: 'text', required: false, defaultValue: '' },
          ],
        })
        .returning();

      // Acme Workflow 1: Order Triage (Trigger -> Condition -> Webhook / Task -> Webhook)
      const orderGraph: WorkflowGraph = {
        nodes: [
          {
            id: 'trigger_1',
            type: 'trigger',
            label: 'Order Created Webhook',
            position: { x: 250, y: 40 },
            config: {
              description: 'Triggered when a new order is placed',
              samplePayload: { orderId: 'ORD-1001', amount: 1500, email: 'buyer@example.com' },
            },
          },
          {
            id: 'cond_1',
            type: 'condition',
            label: 'High Value Check',
            position: { x: 250, y: 180 },
            config: {
              combinator: 'AND',
              rules: [{ left: '{{trigger.payload.amount}}', operator: '>=', right: 1000 }],
            },
          },
          {
            id: 'task_1',
            type: 'task',
            label: 'Compliance Approval',
            position: { x: 80, y: 340 },
            config: {
              taskTypeId: kycTaskType!.id,
              title: 'Review order {{trigger.payload.orderId}}',
              description: 'Order amount exceeds 1000 threshold.',
              assigneeMode: 'static',
              assigneeUserId: acmeReviewer!.id,
            },
          },
          {
            id: 'wh_auto',
            type: 'outbound_webhook',
            label: 'Auto-Approve Notification',
            position: { x: 420, y: 340 },
            config: {
              method: 'POST',
              url: 'https://httpbin.org/post',
              headers: { 'Content-Type': 'application/json' },
              body: { orderId: '{{trigger.payload.orderId}}', status: 'auto_approved' },
              timeoutMs: 5000,
              retryPolicy: { maxAttempts: 2, backoffMs: 500 },
              onFailure: 'halt',
            },
          },
          {
            id: 'wh_approved',
            type: 'outbound_webhook',
            label: 'Fulfill Approved Order',
            position: { x: 80, y: 500 },
            config: {
              method: 'POST',
              url: 'https://httpbin.org/post',
              headers: { 'Content-Type': 'application/json' },
              body: { orderId: '{{trigger.payload.orderId}}', status: 'manually_approved' },
              timeoutMs: 5000,
              retryPolicy: { maxAttempts: 3, backoffMs: 1000 },
              onFailure: 'halt',
            },
          },
        ],
        edges: [
          { id: 'e1', source: 'trigger_1', target: 'cond_1', sourceHandle: 'default' },
          { id: 'e2', source: 'cond_1', target: 'task_1', sourceHandle: 'true' },
          { id: 'e3', source: 'cond_1', target: 'wh_auto', sourceHandle: 'false' },
          { id: 'e4', source: 'task_1', target: 'wh_approved', sourceHandle: 'success' },
        ],
      };

      const [wf1] = await db
        .insert(workflows)
        .values({
          tenantId: acme!.id,
          name: 'Order Triage & Compliance Review',
          description: 'Routes high-value orders to manual review and auto-approves small orders.',
          webhookToken: generateOpaqueToken('wh'),
          webhookSigningSecret: generateOpaqueToken('whsec'),
          createdBy: acmeAdmin!.id,
        })
        .returning();

      const [wf1v1] = await db
        .insert(workflowVersions)
        .values({
          tenantId: acme!.id,
          workflowId: wf1!.id,
          versionNumber: 1,
          isPublished: true,
          graphJson: orderGraph,
          createdBy: acmeAdmin!.id,
          publishedAt: new Date(),
        })
        .returning();

      await db
        .update(workflows)
        .set({ publishedVersionId: wf1v1!.id })
        .where(eq(workflows.id, wf1!.id));

      // Acme Workflow 2: Customer Welcome Sync
      const welcomeGraph: WorkflowGraph = {
        nodes: [
          {
            id: 'trigger_1',
            type: 'trigger',
            label: 'Customer Signup',
            position: { x: 250, y: 40 },
            config: { samplePayload: { email: 'new@acme.com', plan: 'pro' } },
          },
          {
            id: 'cond_plan',
            type: 'condition',
            label: 'Enterprise or Pro?',
            position: { x: 250, y: 180 },
            config: {
              combinator: 'OR',
              rules: [
                { left: '{{trigger.payload.plan}}', operator: '==', right: 'enterprise' },
                { left: '{{trigger.payload.plan}}', operator: '==', right: 'pro' },
              ],
            },
          },
          {
            id: 'wh_crm',
            type: 'outbound_webhook',
            label: 'Sync to VIP CRM',
            position: { x: 100, y: 340 },
            config: {
              method: 'POST',
              url: 'https://httpbin.org/post',
              headers: {},
              body: { email: '{{trigger.payload.email}}', tier: 'VIP' },
              timeoutMs: 5000,
              retryPolicy: { maxAttempts: 2, backoffMs: 500 },
              onFailure: 'halt',
            },
          },
          {
            id: 'wh_std',
            type: 'outbound_webhook',
            label: 'Send Standard Welcome',
            position: { x: 400, y: 340 },
            config: {
              method: 'POST',
              url: 'https://httpbin.org/post',
              headers: {},
              body: { email: '{{trigger.payload.email}}', tier: 'standard' },
              timeoutMs: 5000,
              retryPolicy: { maxAttempts: 2, backoffMs: 500 },
              onFailure: 'halt',
            },
          },
        ],
        edges: [
          { id: 'e1', source: 'trigger_1', target: 'cond_plan', sourceHandle: 'default' },
          { id: 'e2', source: 'cond_plan', target: 'wh_crm', sourceHandle: 'true' },
          { id: 'e3', source: 'cond_plan', target: 'wh_std', sourceHandle: 'false' },
        ],
      };

      const [wf2] = await db
        .insert(workflows)
        .values({
          tenantId: acme!.id,
          name: 'Customer Onboarding Router',
          description: 'Segments new signups into VIP CRM or standard welcome.',
          webhookToken: generateOpaqueToken('wh'),
          webhookSigningSecret: generateOpaqueToken('whsec'),
          createdBy: acmeAdmin!.id,
        })
        .returning();

      const [wf2v1] = await db
        .insert(workflowVersions)
        .values({
          tenantId: acme!.id,
          workflowId: wf2!.id,
          versionNumber: 1,
          isPublished: true,
          graphJson: welcomeGraph,
          createdBy: acmeAdmin!.id,
          publishedAt: new Date(),
        })
        .returning();

      await db
        .update(workflows)
        .set({ publishedVersionId: wf2v1!.id })
        .where(eq(workflows.id, wf2!.id));

      await db.insert(auditLogs).values({
        tenantId: acme!.id,
        actorUserId: acmeAdmin!.id,
        action: 'SEED_TENANT_INITIALIZED',
        resourceType: 'tenant',
        resourceId: acme!.id,
        metadataJson: { workflowsSeeded: 2 },
      });

      console.log('Seeded Tenant 1: Acme Corp (admin@acme.test / reviewer@acme.test, password: Password123!)');
    }

    // 3. Tenant 2: Globex Health
    let [globex] = await db.select().from(tenants).where(eq(tenants.slug, 'globex-health')).limit(1);
    if (!globex) {
      [globex] = await db
        .insert(tenants)
        .values({ name: 'Globex Health', slug: 'globex-health', status: 'ACTIVE' })
        .returning();

      await db.insert(tenantSettings).values({
        tenantId: globex!.id,
        timezone: 'America/New_York',
        webhookSigningSecret: generateOpaqueToken('tsec'),
        rateLimitCeiling: 60,
      });

      const [globexAdmin, globexAgent] = await db
        .insert(users)
        .values([
          {
            tenantId: globex!.id,
            email: 'admin@globex.test',
            name: 'Grace Admin',
            passwordHash: demoPasswordHash,
            role: 'TENANT_ADMIN',
          },
          {
            tenantId: globex!.id,
            email: 'support@globex.test',
            name: 'Sam Support',
            passwordHash: demoPasswordHash,
            role: 'MEMBER',
          },
        ])
        .returning();

      const [ticketTaskType] = await db
        .insert(taskTypes)
        .values({
          tenantId: globex!.id,
          name: 'Support Ticket Escalation',
          description: 'Escalation form for urgent customer tickets',
          fieldsJson: [
            {
              name: 'severity',
              label: 'Severity',
              type: 'single-select',
              required: true,
              options: ['P1 - Critical', 'P2 - High', 'P3 - Normal'],
              defaultValue: 'P2 - High',
            },
            { name: 'resolution_summary', label: 'Resolution Summary', type: 'text', required: true },
            { name: 'attachment', label: 'Diagnostic Log', type: 'file_upload', required: false },
          ],
        })
        .returning();

      const ticketGraph: WorkflowGraph = {
        nodes: [
          {
            id: 'trigger_1',
            type: 'trigger',
            label: 'Support Ticket Raised',
            position: { x: 250, y: 40 },
            config: { samplePayload: { ticketId: 'TKT-900', subject: 'URGENT: API down' } },
          },
          {
            id: 'cond_urgent',
            type: 'condition',
            label: 'Is Urgent Subject?',
            position: { x: 250, y: 180 },
            config: {
              combinator: 'AND',
              rules: [{ left: '{{trigger.payload.subject}}', operator: 'contains', right: 'URGENT' }],
            },
          },
          {
            id: 'task_escalate',
            type: 'task',
            label: 'Handle Urgent Ticket',
            position: { x: 100, y: 340 },
            config: {
              taskTypeId: ticketTaskType!.id,
              title: 'Urgent ticket {{trigger.payload.ticketId}}',
              assigneeMode: 'static',
              assigneeUserId: globexAgent!.id,
            },
          },
          {
            id: 'wh_ack',
            type: 'outbound_webhook',
            label: 'Send Standard Ack',
            position: { x: 400, y: 340 },
            config: {
              method: 'POST',
              url: 'https://httpbin.org/post',
              headers: {},
              body: { ticketId: '{{trigger.payload.ticketId}}', queued: true },
              timeoutMs: 5000,
              retryPolicy: { maxAttempts: 2, backoffMs: 500 },
              onFailure: 'halt',
            },
          },
        ],
        edges: [
          { id: 'e1', source: 'trigger_1', target: 'cond_urgent', sourceHandle: 'default' },
          { id: 'e2', source: 'cond_urgent', target: 'task_escalate', sourceHandle: 'true' },
          { id: 'e3', source: 'cond_urgent', target: 'wh_ack', sourceHandle: 'false' },
        ],
      };

      const [gWf1] = await db
        .insert(workflows)
        .values({
          tenantId: globex!.id,
          name: 'Urgent Ticket Escalation',
          description: 'Assigns urgent tickets to support and sends acks for normal tickets.',
          webhookToken: generateOpaqueToken('wh'),
          webhookSigningSecret: generateOpaqueToken('whsec'),
          createdBy: globexAdmin!.id,
        })
        .returning();

      const [gWf1v1] = await db
        .insert(workflowVersions)
        .values({
          tenantId: globex!.id,
          workflowId: gWf1!.id,
          versionNumber: 1,
          isPublished: true,
          graphJson: ticketGraph,
          createdBy: globexAdmin!.id,
          publishedAt: new Date(),
        })
        .returning();

      await db
        .update(workflows)
        .set({ publishedVersionId: gWf1v1!.id })
        .where(eq(workflows.id, gWf1!.id));

      const alertGraph: WorkflowGraph = {
        nodes: [
          {
            id: 'trigger_1',
            type: 'trigger',
            label: 'Lab Result Webhook',
            position: { x: 250, y: 40 },
            config: { samplePayload: { patientCode: 'P-42', status: 'ready' } },
          },
          {
            id: 'wh_notify',
            type: 'outbound_webhook',
            label: 'Notify Portal',
            position: { x: 250, y: 200 },
            config: {
              method: 'POST',
              url: 'https://httpbin.org/post',
              headers: {},
              body: { patientCode: '{{trigger.payload.patientCode}}', notified: true },
              timeoutMs: 5000,
              retryPolicy: { maxAttempts: 2, backoffMs: 500 },
              onFailure: 'halt',
            },
          },
        ],
        edges: [{ id: 'e1', source: 'trigger_1', target: 'wh_notify', sourceHandle: 'default' }],
      };

      const [gWf2] = await db
        .insert(workflows)
        .values({
          tenantId: globex!.id,
          name: 'Lab Result Notification',
          description: 'Forwards lab readiness events to the patient portal.',
          webhookToken: generateOpaqueToken('wh'),
          webhookSigningSecret: generateOpaqueToken('whsec'),
          createdBy: globexAdmin!.id,
        })
        .returning();

      const [gWf2v1] = await db
        .insert(workflowVersions)
        .values({
          tenantId: globex!.id,
          workflowId: gWf2!.id,
          versionNumber: 1,
          isPublished: true,
          graphJson: alertGraph,
          createdBy: globexAdmin!.id,
          publishedAt: new Date(),
        })
        .returning();

      await db
        .update(workflows)
        .set({ publishedVersionId: gWf2v1!.id })
        .where(eq(workflows.id, gWf2!.id));

      await db.insert(auditLogs).values({
        tenantId: globex!.id,
        actorUserId: globexAdmin!.id,
        action: 'SEED_TENANT_INITIALIZED',
        resourceType: 'tenant',
        resourceId: globex!.id,
        metadataJson: { workflowsSeeded: 2 },
      });

      console.log('Seeded Tenant 2: Globex Health (admin@globex.test / support@globex.test, password: Password123!)');
    }

    console.log('Seed completed.');
  } finally {
    await pool.end();
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
