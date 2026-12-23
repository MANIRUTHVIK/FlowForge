import { Body, Controller, Get, Inject, NotFoundException, Param, Post, Res, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { asc, desc, eq } from 'drizzle-orm';
import { WorkflowAiService, type AiWorkflowAssistantResult } from '@flowforge/ai';
import { AiChatMessageDtoSchema, type AiChatMessageDto } from '@flowforge/contracts';
import { aiConversations, aiMessages, taskTypes, users } from '@flowforge/database';
import { createLogger, ok } from '@flowforge/shared';
import { CurrentUser, JwtAuthGuard, TenantUserGuard, type AuthPrincipal } from '../common/auth.guards.js';
import { DbService } from '../common/db.service.js';
import { RedisService } from '../common/redis.service.js';
import { ZodValidationPipe } from '../common/zod.pipe.js';

const aiLogger = createLogger('flowforge-ai');

function toFriendlyAiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('503') || raw.includes('429') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return 'The AI assistant is temporarily busy. Please try again in a few seconds.';
  }
  if (raw.includes('API_KEY') || raw.includes('API key') || raw.includes('401') || raw.includes('403')) {
    return 'AI assistant credentials are invalid or missing. Please contact your workspace administrator.';
  }
  if (raw.includes('404') || raw.includes('not found')) {
    return 'The configured AI model is currently unavailable. Please try again later.';
  }
  return 'Unable to generate a workflow right now. Please try again.';
}

@Controller('api/v1/ai')
@UseGuards(JwtAuthGuard, TenantUserGuard)
export class AiController {
  private readonly aiService: WorkflowAiService;

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {
    this.aiService = new WorkflowAiService(
      process.env.GEMINI_API_KEY,
      process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite',
      this.redis.client,
    );
  }

  @Get('conversations')
  async listConversations(@CurrentUser() user: AuthPrincipal) {
    const rows = await this.db.withTenant(user.tenantId!, async (tx) =>
      tx
        .select()
        .from(aiConversations)
        .where(eq(aiConversations.userId, user.userId))
        .orderBy(desc(aiConversations.updatedAt))
        .limit(20),
    );
    return ok(rows);
  }

  @Get('conversations/:id')
  async getConversation(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const result = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [conv] = await tx
        .select()
        .from(aiConversations)
        .where(eq(aiConversations.id, id))
        .limit(1);
      if (!conv) throw new NotFoundException('Conversation not found');

      const messages = await tx
        .select()
        .from(aiMessages)
        .where(eq(aiMessages.conversationId, id))
        .orderBy(asc(aiMessages.createdAt));

      return { conversation: conv, messages };
    });
    return ok(result);
  }

  private async prepareContext(user: AuthPrincipal, body: AiChatMessageDto) {
    const tenantId = user.tenantId!;
    return this.db.withTenant(tenantId, async (tx) => {
      let convId = body.conversationId;
      if (convId) {
        const [existing] = await tx
          .select({ id: aiConversations.id })
          .from(aiConversations)
          .where(eq(aiConversations.id, convId))
          .limit(1);
        if (!existing) throw new NotFoundException('Conversation not found');
      } else {
        const [created] = await tx
          .insert(aiConversations)
          .values({
            tenantId,
            userId: user.userId,
            workflowId: body.workflowId ?? null,
            title: body.message.slice(0, 60),
            draftGraphJson: body.currentGraph ?? null,
          })
          .returning();
        convId = created!.id;
      }

      const cached = await this.aiService.getCachedMessages(tenantId, convId);
      const dbMessages = cached
        ? cached
        : (
            await tx
              .select({ role: aiMessages.role, content: aiMessages.content })
              .from(aiMessages)
              .where(eq(aiMessages.conversationId, convId))
              .orderBy(asc(aiMessages.createdAt))
          ).map((m) => ({ role: m.role, content: m.content }));

      const tenantTaskTypes = await tx
        .select({
          id: taskTypes.id,
          name: taskTypes.name,
          description: taskTypes.description,
          fields: taskTypes.fieldsJson,
        })
        .from(taskTypes);

      const tenantUsers = await tx
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
        })
        .from(users)
        .where(eq(users.isActive, true));

      return {
        conversationId: convId,
        history: dbMessages,
        tenantContext: {
          tenantId,
          taskTypes: tenantTaskTypes,
          users: tenantUsers,
        },
      };
    });
  }

  private async persistTurn(
    tenantId: string,
    conversationId: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
    userMessage: string,
    aiResult: AiWorkflowAssistantResult,
  ) {
    await this.db.withTenant(tenantId, async (tx) => {
      await tx.insert(aiMessages).values([
        { tenantId, conversationId, role: 'user', content: userMessage },
        { tenantId, conversationId, role: 'assistant', content: aiResult.reply },
      ]);

      await tx
        .update(aiConversations)
        .set({
          ...(aiResult.graph ? { draftGraphJson: aiResult.graph } : {}),
          updatedAt: new Date(),
        })
        .where(eq(aiConversations.id, conversationId));
    });

    await this.aiService.cacheRecentMessages(tenantId, conversationId, [
      ...history,
      { role: 'user', content: userMessage },
      { role: 'assistant', content: aiResult.reply },
    ]);
  }

  @Post('chat')
  async chat(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodValidationPipe(AiChatMessageDtoSchema)) body: AiChatMessageDto,
  ) {
    const tenantId = user.tenantId!;
    const { conversationId, history, tenantContext } = await this.prepareContext(user, body);

    let aiResult: AiWorkflowAssistantResult;
    try {
      aiResult = await this.aiService.generateOrClarify({
        tenantContext,
        history,
        latestMessage: body.message,
        currentGraph: body.currentGraph,
      });
    } catch (err) {
      aiLogger.error({ err }, 'AI chat failed');
      throw new ServiceUnavailableException(toFriendlyAiError(err));
    }

    await this.persistTurn(tenantId, conversationId, history, body.message, aiResult);

    return ok({
      conversationId,
      ...aiResult,
    });
  }

  @Post('chat/stream')
  async chatStream(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodValidationPipe(AiChatMessageDtoSchema)) body: AiChatMessageDto,
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const tenantId = user.tenantId!;
      sendEvent({ type: 'status', text: 'Loading tenant context...' });
      const { conversationId, history, tenantContext } = await this.prepareContext(user, body);

      sendEvent({ type: 'status', text: 'Designing workflow...' });
      const aiResult = await this.aiService.generateOrClarifyStream(
        {
          tenantContext,
          history,
          latestMessage: body.message,
          currentGraph: body.currentGraph,
        },
        (delta) => {
          sendEvent({ type: 'chunk', delta });
        },
      );

      await this.persistTurn(tenantId, conversationId, history, body.message, aiResult);
      sendEvent({
        type: 'done',
        data: {
          conversationId,
          ...aiResult,
        },
      });
    } catch (err) {
      aiLogger.error({ err }, 'AI streaming failed');
      sendEvent({
        type: 'error',
        message: toFriendlyAiError(err),
      });
    } finally {
      res.end();
    }
  }
}
