import { GoogleGenAI } from '@google/genai';
import {
  WorkflowGraphSchema,
  validateWorkflowGraph,
  type TaskFieldDefinition,
  type WorkflowGraph,
} from '@flowforge/contracts';
import type { Redis } from 'ioredis';
import { z } from 'zod';

export interface TenantAiContext {
  tenantId: string;
  taskTypes: Array<{
    id: string;
    name: string;
    description?: string | null;
    fields: TaskFieldDefinition[];
  }>;
  users: Array<{
    id: string;
    name: string;
    email: string;
    role: string;
  }>;
}

export interface AiChatMessageInput {
  role: 'user' | 'assistant';
  content: string;
}

const AiResponseEnvelopeSchema = z.object({
  status: z.enum(['clarifying', 'ready']),
  reply: z.string().min(1),
  questions: z
    .array(z.string())
    .nullish()
    .transform((v) => v ?? undefined),
  graph: WorkflowGraphSchema.nullish().transform((v) => v ?? undefined),
});

export type AiWorkflowAssistantResult = z.infer<typeof AiResponseEnvelopeSchema> & {
  validationErrors?: string[];
};

export function buildWorkflowAssistantSystemPrompt(ctx: TenantAiContext): string {
  return `You are the FlowForge Automation Architect AI assistant.
Your job is to help a tenant user design or modify an automated workflow graph in plain English.

CRITICAL RULES:
1. NEVER guess missing details. If the user's request is ambiguous (missing condition field/operator/value, missing outbound webhook URL/method, missing task type, or missing task assignee), set status="clarifying" and ask concise clarifying questions in "questions" and "reply".
2. If the user is asking a question about the current workflow or general help (not requesting a change), set status="clarifying", omit "questions" and "graph", and answer clearly in "reply".
3. ONLY use the requesting tenant's task types and users listed below. NEVER invent UUIDs.
3. Every workflow MUST have:
   - Exactly ONE "trigger" node (type: "trigger")
   - Action/logic nodes of types: "condition", "outbound_webhook", "task"
   - Edges connecting nodes. Condition nodes MUST have both "true" and "false" sourceHandle edges. Task nodes use "success" and/or "failure" sourceHandle edges. Other nodes use "default".
4. Template variables use {{trigger.payload.<field>}} or {{nodes.<nodeId>.output.<field>}}.
5. Condition operators allowed: ==, !=, >, >=, <, <=, contains, starts_with, is_empty.
6. You NEVER publish workflows. You only return a draft graph for human review.

TENANT TASK TYPES:
${JSON.stringify(ctx.taskTypes, null, 2)}

TENANT ACTIVE USERS:
${JSON.stringify(ctx.users, null, 2)}

EXACT NODE & EDGE SCHEMA (when status is "ready"):
- Every node has: { "id": "string", "type": "...", "label": "string", "position": { "x": number, "y": number }, "config": {...} }
- "trigger" config: { "description"?: string, "samplePayload"?: object }
- "condition" config: { "combinator": "AND" | "OR", "rules": [{ "left": "{{trigger.payload.amount}}", "operator": ">", "right": 1000 }] }
- "outbound_webhook" config: { "method": "GET"|"POST"|"PUT"|"PATCH"|"DELETE", "url": "https://...", "headers": {}, "body"?: any, "timeoutMs": 5000, "retryPolicy": { "maxAttempts": 3, "backoffMs": 1000 }, "onFailure": "halt" | "route_failure" }
- "task" config: { "taskTypeId": "<uuid from TENANT TASK TYPES>", "title": "string", "description"?: "string", "assigneeMode": "static" | "dynamic", "assigneeUserId"?: "<uuid from TENANT ACTIVE USERS>", "assigneeTemplate"?: "string" }
- Every edge has: { "id": "string", "source": "nodeId", "target": "nodeId", "sourceHandle": "default" | "true" | "false" | "success" | "failure" }

Respond ONLY with valid JSON matching this exact shape:
{
  "status": "clarifying" | "ready",
  "reply": "Human-friendly explanation or clarifying prompt",
  "questions": ["Optional list of clarifying questions when status is clarifying"],
  "graph": { "nodes": [...], "edges": [...] } // Included ONLY when status is "ready"
}`;
}

export class WorkflowAiService {
  private readonly genai: GoogleGenAI | null;
  private readonly model: string;

  constructor(
    apiKey: string | undefined,
    model = process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite',
    private readonly redis?: Redis | null,
  ) {
    this.genai = apiKey && !apiKey.startsWith('YOUR_') ? new GoogleGenAI({ apiKey }) : null;
    this.model = model;
  }

  async cacheRecentMessages(
    tenantId: string,
    conversationId: string,
    messages: AiChatMessageInput[],
  ): Promise<void> {
    if (!this.redis) return;
    try {
      const key = `tenant:${tenantId}:ai:conv:${conversationId}:messages`;
      await this.redis.set(key, JSON.stringify(messages.slice(-20)), 'EX', 3600);
    } catch {
      // Redis is an optimization cache; PostgreSQL remains source of truth
    }
  }

  async getCachedMessages(
    tenantId: string,
    conversationId: string,
  ): Promise<AiChatMessageInput[] | null> {
    if (!this.redis) return null;
    try {
      const key = `tenant:${tenantId}:ai:conv:${conversationId}:messages`;
      const raw = await this.redis.get(key);
      return raw ? (JSON.parse(raw) as AiChatMessageInput[]) : null;
    } catch {
      return null;
    }
  }

  private buildRequest(params: {
    tenantContext: TenantAiContext;
    history: AiChatMessageInput[];
    latestMessage: string;
    currentGraph?: WorkflowGraph | null;
  }) {
    const systemPrompt = buildWorkflowAssistantSystemPrompt(params.tenantContext);
    const contents = [
      ...params.history.slice(-12).map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      {
        role: 'user',
        parts: [
          {
            text: params.currentGraph
              ? `Current draft workflow graph:\n${JSON.stringify(params.currentGraph)}\n\nUser request:\n${params.latestMessage}`
              : params.latestMessage,
          },
        ],
      },
    ];
    return { systemPrompt, contents };
  }

  private parseAndValidate(
    rawText: string,
    tenantContext: TenantAiContext,
  ): AiWorkflowAssistantResult {
    const cleaned = rawText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(cleaned);
    } catch {
      return {
        status: 'clarifying',
        reply: 'I encountered an issue formatting the workflow response. Could you rephrase your request?',
      };
    }

    const envelope = AiResponseEnvelopeSchema.safeParse(parsedJson);
    if (!envelope.success) {
      return {
        status: 'clarifying',
        reply: 'The generated workflow did not match the required schema. Please clarify your workflow steps.',
        validationErrors: envelope.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      };
    }

    if (envelope.data.status === 'ready' && envelope.data.graph) {
      const validation = validateWorkflowGraph(envelope.data.graph, { strictPublish: false });
      const tenantErrors = this.validateTenantScopedRefs(envelope.data.graph, tenantContext);
      const allErrors = [...validation.errors, ...tenantErrors];

      if (allErrors.length > 0) {
        return {
          status: 'clarifying',
          reply: `Generated workflow failed validation: ${allErrors.join('; ')}. Please clarify or adjust.`,
          validationErrors: allErrors,
        };
      }
    }

    return envelope.data;
  }

  private getCandidateModels(): string[] {
    const fallbacks = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-3.8-flash'];
    return [this.model, ...fallbacks.filter((m) => m !== this.model)];
  }

  private isRetryableCapacityError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err);
    return msg.includes('503') || msg.includes('429') || msg.includes('UNAVAILABLE');
  }

  async generateOrClarify(params: {
    tenantContext: TenantAiContext;
    history: AiChatMessageInput[];
    latestMessage: string;
    currentGraph?: WorkflowGraph | null;
  }): Promise<AiWorkflowAssistantResult> {
    if (!this.genai) {
      return {
        status: 'clarifying',
        reply:
          'GEMINI_API_KEY is not configured yet. Please add your Gemini API key in .env to enable AI workflow generation.',
        questions: ['Configure GEMINI_API_KEY in .env and restart the API server.'],
      };
    }

    const { systemPrompt, contents } = this.buildRequest(params);
    const models = this.getCandidateModels();
    let lastError: unknown;

    for (const modelName of models) {
      try {
        const response = await this.genai.models.generateContent({
          model: modelName,
          contents,
          config: {
            systemInstruction: systemPrompt,
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        });
        return this.parseAndValidate(response.text ?? '{}', params.tenantContext);
      } catch (err) {
        lastError = err;
        if (!this.isRetryableCapacityError(err)) throw err;
      }
    }

    throw lastError;
  }

  async generateOrClarifyStream(
    params: {
      tenantContext: TenantAiContext;
      history: AiChatMessageInput[];
      latestMessage: string;
      currentGraph?: WorkflowGraph | null;
    },
    onChunk: (delta: string) => void,
  ): Promise<AiWorkflowAssistantResult> {
    if (!this.genai) {
      return {
        status: 'clarifying',
        reply:
          'GEMINI_API_KEY is not configured yet. Please add your Gemini API key in .env to enable AI workflow generation.',
        questions: ['Configure GEMINI_API_KEY in .env and restart the API server.'],
      };
    }

    const { systemPrompt, contents } = this.buildRequest(params);
    const models = this.getCandidateModels();
    let lastError: unknown;

    for (const modelName of models) {
      try {
        const stream = await this.genai.models.generateContentStream({
          model: modelName,
          contents,
          config: {
            systemInstruction: systemPrompt,
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        });

        let fullText = '';
        for await (const chunk of stream) {
          const delta = chunk.text ?? '';
          if (delta) {
            fullText += delta;
            onChunk(delta);
          }
        }

        return this.parseAndValidate(fullText || '{}', params.tenantContext);
      } catch (err) {
        lastError = err;
        if (!this.isRetryableCapacityError(err)) throw err;
      }
    }

    throw lastError;
  }

  private validateTenantScopedRefs(graph: WorkflowGraph, ctx: TenantAiContext): string[] {
    const errors: string[] = [];
    const validTaskTypes = new Set(ctx.taskTypes.map((t) => t.id));
    const validUsers = new Set(ctx.users.map((u) => u.id));

    for (const node of graph.nodes) {
      if (node.type === 'task') {
        if (!validTaskTypes.has(node.config.taskTypeId)) {
          errors.push(`Task node "${node.label}" references unknown taskTypeId "${node.config.taskTypeId}".`);
        }
        if (
          node.config.assigneeMode === 'static' &&
          node.config.assigneeUserId &&
          !validUsers.has(node.config.assigneeUserId)
        ) {
          errors.push(`Task node "${node.label}" references unknown assigneeUserId "${node.config.assigneeUserId}".`);
        }
      }
    }
    return errors;
  }
}
