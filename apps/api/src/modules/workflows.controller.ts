import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import {
  CreateWorkflowDtoSchema,
  UpdateWorkflowDraftDtoSchema,
  validateWorkflowGraph,
  type CreateWorkflowDto,
  type UpdateWorkflowDraftDto,
  type WorkflowGraph,
} from '@flowforge/contracts';
import { workflowVersions, workflows } from '@flowforge/database';
import { generateOpaqueToken, ok } from '@flowforge/shared';
import { CurrentUser, JwtAuthGuard, TenantUserGuard, type AuthPrincipal } from '../common/auth.guards.js';
import { DbService } from '../common/db.service.js';
import { ZodValidationPipe } from '../common/zod.pipe.js';

const DEFAULT_GRAPH: WorkflowGraph = {
  nodes: [
    {
      id: 'trigger_1',
      type: 'trigger',
      label: 'API Trigger',
      position: { x: 250, y: 60 },
      config: { description: 'Inbound HTTP JSON trigger' },
    },
  ],
  edges: [],
};

@Controller('api/v1/workflows')
@UseGuards(JwtAuthGuard, TenantUserGuard)
export class WorkflowsController {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  @Get()
  async list(@CurrentUser() user: AuthPrincipal) {
    const rows = await this.db.withTenant(user.tenantId!, async (tx) =>
      tx.select().from(workflows).orderBy(desc(workflows.updatedAt)),
    );
    return ok(rows);
  }

  @Get(':id')
  async getOne(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const result = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [wf] = await tx.select().from(workflows).where(eq(workflows.id, id)).limit(1);
      if (!wf) throw new NotFoundException('Workflow not found');

      const versions = await tx
        .select()
        .from(workflowVersions)
        .where(eq(workflowVersions.workflowId, id))
        .orderBy(desc(workflowVersions.versionNumber));

      const draft = versions.find((v) => !v.isPublished) ?? versions[0];
      return { workflow: wf, draft, versions };
    });
    return ok(result);
  }

  @Post()
  async create(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodValidationPipe(CreateWorkflowDtoSchema)) body: CreateWorkflowDto,
  ) {
    const initialGraph = body.graph ?? DEFAULT_GRAPH;
    const validation = validateWorkflowGraph(initialGraph, { strictPublish: false });
    if (!validation.valid) {
      throw new BadRequestException(validation.errors.join('; '));
    }

    const created = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [wf] = await tx
        .insert(workflows)
        .values({
          tenantId: user.tenantId!,
          name: body.name,
          description: body.description ?? null,
          webhookToken: generateOpaqueToken('wh'),
          webhookSigningSecret: generateOpaqueToken('whsec'),
          createdBy: user.userId,
        })
        .returning();

      const [draft] = await tx
        .insert(workflowVersions)
        .values({
          tenantId: user.tenantId!,
          workflowId: wf!.id,
          versionNumber: 1,
          isPublished: false,
          graphJson: initialGraph,
          createdBy: user.userId,
        })
        .returning();

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'WORKFLOW_CREATED',
        resourceType: 'workflow',
        resourceId: wf!.id,
        metadata: { name: body.name },
      });

      return { workflow: wf!, draft: draft! };
    });
    return ok(created, 'Workflow created');
  }

  @Patch(':id')
  async updateDraft(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateWorkflowDraftDtoSchema)) body: UpdateWorkflowDraftDto,
  ) {
    const validation = validateWorkflowGraph(body.graph, { strictPublish: false });
    if (!validation.valid) {
      throw new BadRequestException(validation.errors.join('; '));
    }

    const updated = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [wf] = await tx.select().from(workflows).where(eq(workflows.id, id)).limit(1);
      if (!wf) throw new NotFoundException('Workflow not found');

      if (body.name !== undefined || body.description !== undefined) {
        await tx
          .update(workflows)
          .set({
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.description !== undefined ? { description: body.description } : {}),
            updatedAt: new Date(),
          })
          .where(eq(workflows.id, id));
      }

      const [existingDraft] = await tx
        .select()
        .from(workflowVersions)
        .where(and(eq(workflowVersions.workflowId, id), eq(workflowVersions.isPublished, false)))
        .limit(1);

      let draft;
      if (existingDraft) {
        [draft] = await tx
          .update(workflowVersions)
          .set({ graphJson: body.graph })
          .where(eq(workflowVersions.id, existingDraft.id))
          .returning();
      } else {
        const latestVersions = await tx
          .select({ versionNumber: workflowVersions.versionNumber })
          .from(workflowVersions)
          .where(eq(workflowVersions.workflowId, id))
          .orderBy(desc(workflowVersions.versionNumber))
          .limit(1);

        const nextVer = (latestVersions[0]?.versionNumber ?? 0) + 1;
        [draft] = await tx
          .insert(workflowVersions)
          .values({
            tenantId: user.tenantId!,
            workflowId: id,
            versionNumber: nextVer,
            isPublished: false,
            graphJson: body.graph,
            createdBy: user.userId,
          })
          .returning();
      }

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'WORKFLOW_DRAFT_SAVED',
        resourceType: 'workflow',
        resourceId: id,
      });

      return draft;
    });
    return ok(updated, 'Draft saved');
  }

  @Post(':id/publish')
  async publish(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const published = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [draft] = await tx
        .select()
        .from(workflowVersions)
        .where(and(eq(workflowVersions.workflowId, id), eq(workflowVersions.isPublished, false)))
        .limit(1);

      if (!draft) {
        throw new BadRequestException('No unpublished draft found to publish');
      }

      const validation = validateWorkflowGraph(draft.graphJson, { strictPublish: true });
      if (!validation.valid) {
        throw new BadRequestException(`Cannot publish workflow: ${validation.errors.join('; ')}`);
      }

      const [pubVer] = await tx
        .update(workflowVersions)
        .set({ isPublished: true, publishedAt: new Date() })
        .where(eq(workflowVersions.id, draft.id))
        .returning();

      const [wf] = await tx
        .update(workflows)
        .set({ publishedVersionId: pubVer!.id, updatedAt: new Date() })
        .where(eq(workflows.id, id))
        .returning();

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'WORKFLOW_PUBLISHED',
        resourceType: 'workflow',
        resourceId: id,
        metadata: { versionNumber: pubVer!.versionNumber, versionId: pubVer!.id },
      });

      return { workflow: wf, publishedVersion: pubVer };
    });
    return ok(published, 'Workflow published');
  }

  @Post(':id/rollback/:versionId')
  async rollback(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Param('versionId') versionId: string,
  ) {
    const result = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [targetVer] = await tx
        .select()
        .from(workflowVersions)
        .where(
          and(
            eq(workflowVersions.id, versionId),
            eq(workflowVersions.workflowId, id),
            eq(workflowVersions.isPublished, true),
          ),
        )
        .limit(1);

      if (!targetVer) {
        throw new NotFoundException('Published version not found');
      }

      const [wf] = await tx
        .update(workflows)
        .set({ publishedVersionId: targetVer.id, updatedAt: new Date() })
        .where(eq(workflows.id, id))
        .returning();

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'WORKFLOW_ROLLED_BACK',
        resourceType: 'workflow',
        resourceId: id,
        metadata: { targetVersionId: targetVer.id, versionNumber: targetVer.versionNumber },
      });

      return wf;
    });
    return ok(result, 'Rolled back to selected published version');
  }

  @Post(':id/duplicate')
  async duplicate(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const duplicated = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [source] = await tx.select().from(workflows).where(eq(workflows.id, id)).limit(1);
      if (!source) throw new NotFoundException('Workflow not found');

      const [latestVer] = await tx
        .select()
        .from(workflowVersions)
        .where(eq(workflowVersions.workflowId, id))
        .orderBy(desc(workflowVersions.versionNumber))
        .limit(1);

      const [newWf] = await tx
        .insert(workflows)
        .values({
          tenantId: user.tenantId!,
          name: `${source.name} (Copy)`,
          description: source.description,
          webhookToken: generateOpaqueToken('wh'),
          webhookSigningSecret: generateOpaqueToken('whsec'),
          createdBy: user.userId,
        })
        .returning();

      await tx.insert(workflowVersions).values({
        tenantId: user.tenantId!,
        workflowId: newWf!.id,
        versionNumber: 1,
        isPublished: false,
        graphJson: latestVer?.graphJson ?? DEFAULT_GRAPH,
        createdBy: user.userId,
      });

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'WORKFLOW_DUPLICATED',
        resourceType: 'workflow',
        resourceId: newWf!.id,
        metadata: { sourceWorkflowId: id },
      });

      return newWf;
    });
    return ok(duplicated, 'Workflow duplicated');
  }

  @Post(':id/archive')
  async archive(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const archived = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [row] = await tx
        .update(workflows)
        .set({ status: 'ARCHIVED', updatedAt: new Date() })
        .where(eq(workflows.id, id))
        .returning();
      if (!row) throw new NotFoundException('Workflow not found');

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'WORKFLOW_ARCHIVED',
        resourceType: 'workflow',
        resourceId: id,
      });
      return row;
    });
    return ok(archived, 'Workflow archived');
  }

  @Post(':id/rotate-webhook-secret')
  async rotateWebhookSecret(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const updated = await this.db.withTenant(user.tenantId!, async (tx) => {
      const newSecret = generateOpaqueToken('whsec');
      const [row] = await tx
        .update(workflows)
        .set({ webhookSigningSecret: newSecret, updatedAt: new Date() })
        .where(eq(workflows.id, id))
        .returning({ id: workflows.id, webhookSigningSecret: workflows.webhookSigningSecret });
      if (!row) throw new NotFoundException('Workflow not found');

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'WORKFLOW_WEBHOOK_SECRET_ROTATED',
        resourceType: 'workflow',
        resourceId: id,
      });
      return row;
    });
    return ok(updated, 'Webhook signing secret rotated');
  }

  @Delete(':id')
  async remove(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const deleted = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [row] = await tx.delete(workflows).where(eq(workflows.id, id)).returning();
      if (!row) throw new NotFoundException('Workflow not found');

      await this.db.writeAuditLog(tx, {
        tenantId: user.tenantId!,
        actorUserId: user.userId,
        action: 'WORKFLOW_DELETED',
        resourceType: 'workflow',
        resourceId: id,
      });
      return row;
    });
    return ok({ deletedId: deleted.id });
  }
}
