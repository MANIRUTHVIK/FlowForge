import type {
  EdgeSourceHandle,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
} from '@flowforge/contracts';
import { evaluateCondition } from './condition.js';
import { interpolateValue, type ExecutionContext } from './template.js';
import { executeOutboundWebhook, type FetchLike } from './webhook.js';

export interface NodeRunRecord {
  nodeId: string;
  nodeType: WorkflowNode['type'];
  status: 'COMPLETED' | 'FAILED' | 'PAUSED';
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  attempt: number;
  errorMessage?: string;
}

export interface EnginePersistenceAdapter {
  recordNodeRun(runId: string, record: NodeRunRecord): Promise<void>;
  saveCheckpoint(
    runId: string,
    state: {
      status: 'RUNNING' | 'WAITING_FOR_TASK' | 'COMPLETED' | 'FAILED';
      currentNodeId: string | null;
      context: ExecutionContext;
      output?: Record<string, unknown>;
      errorMessage?: string;
    },
  ): Promise<void>;
  createTaskAndPause(params: {
    runId: string;
    nodeId: string;
    taskTypeId: string;
    assigneeUserId: string;
    title: string;
    description?: string;
  }): Promise<{ taskId: string }>;
}

export interface EngineRunResult {
  status: 'COMPLETED' | 'FAILED' | 'WAITING_FOR_TASK';
  context: ExecutionContext;
  output?: Record<string, unknown>;
  taskId?: string;
  errorMessage?: string;
}

export class WorkflowEngine {
  constructor(
    private readonly adapter: EnginePersistenceAdapter,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  async startRun(
    runId: string,
    graph: WorkflowGraph,
    triggerPayload: Record<string, unknown>,
  ): Promise<EngineRunResult> {
    const triggerNode = graph.nodes.find((n) => n.type === 'trigger');
    if (!triggerNode) {
      await this.adapter.saveCheckpoint(runId, {
        status: 'FAILED',
        currentNodeId: null,
        context: { trigger: { payload: triggerPayload }, nodes: {} },
        errorMessage: 'Workflow has no trigger node',
      });
      return {
        status: 'FAILED',
        context: { trigger: { payload: triggerPayload }, nodes: {} },
        errorMessage: 'Workflow has no trigger node',
      };
    }

    const context: ExecutionContext = {
      trigger: { payload: triggerPayload },
      nodes: {
        [triggerNode.id]: { output: { payload: triggerPayload } },
      },
    };

    await this.adapter.recordNodeRun(runId, {
      nodeId: triggerNode.id,
      nodeType: 'trigger',
      status: 'COMPLETED',
      input: { payload: triggerPayload },
      output: { payload: triggerPayload },
      attempt: 1,
    });

    const nextNode = this.findNextNode(graph, triggerNode.id, 'default');
    return this.traverse(runId, graph, nextNode, context);
  }

  async resumeFromTask(
    runId: string,
    graph: WorkflowGraph,
    checkpointContext: ExecutionContext,
    taskNodeId: string,
    action: 'complete' | 'reject',
    taskOutput: Record<string, unknown>,
  ): Promise<EngineRunResult> {
    const context: ExecutionContext = {
      trigger: checkpointContext.trigger,
      nodes: {
        ...checkpointContext.nodes,
        [taskNodeId]: { output: { action, ...taskOutput } },
      },
    };

    await this.adapter.recordNodeRun(runId, {
      nodeId: taskNodeId,
      nodeType: 'task',
      status: 'COMPLETED',
      input: { action },
      output: { action, ...taskOutput },
      attempt: 1,
    });

    const handle: EdgeSourceHandle = action === 'complete' ? 'success' : 'failure';
    const nextNode = this.findNextNode(graph, taskNodeId, handle);
    return this.traverse(runId, graph, nextNode, context);
  }

  private async traverse(
    runId: string,
    graph: WorkflowGraph,
    startNode: WorkflowNode | undefined,
    context: ExecutionContext,
  ): Promise<EngineRunResult> {
    let current = startNode;
    let lastOutput: Record<string, unknown> = {};

    while (current) {
      await this.adapter.saveCheckpoint(runId, {
        status: 'RUNNING',
        currentNodeId: current.id,
        context,
      });

      if (current.type === 'condition') {
        const result = evaluateCondition(current.config, context);
        const output = { result };
        context.nodes[current.id] = { output };
        lastOutput = output;

        await this.adapter.recordNodeRun(runId, {
          nodeId: current.id,
          nodeType: 'condition',
          status: 'COMPLETED',
          input: { combinator: current.config.combinator, rules: current.config.rules },
          output,
          attempt: 1,
        });

        current = this.findNextNode(graph, current.id, result ? 'true' : 'false');
        continue;
      }

      if (current.type === 'outbound_webhook') {
        const webhookResult = await executeOutboundWebhook(
          current.config,
          context,
          this.fetchImpl,
        );

        const output = {
          statusCode: webhookResult.statusCode,
          body: webhookResult.body,
          ok: webhookResult.ok,
        };
        context.nodes[current.id] = { output };
        lastOutput = output;

        await this.adapter.recordNodeRun(runId, {
          nodeId: current.id,
          nodeType: 'outbound_webhook',
          status: webhookResult.ok ? 'COMPLETED' : 'FAILED',
          input: { method: current.config.method, url: current.config.url },
          output,
          attempt: webhookResult.attempts,
          errorMessage: webhookResult.error,
        });

        if (!webhookResult.ok) {
          if (current.config.onFailure === 'route_failure') {
            current = this.findNextNode(graph, current.id, 'failure');
            continue;
          }
          const errMsg = webhookResult.error ?? 'Outbound webhook failed';
          await this.adapter.saveCheckpoint(runId, {
            status: 'FAILED',
            currentNodeId: current.id,
            context,
            output,
            errorMessage: errMsg,
          });
          return { status: 'FAILED', context, output, errorMessage: errMsg };
        }

        current = this.findNextNode(graph, current.id, 'default');
        continue;
      }

      if (current.type === 'task') {
        const title = String(interpolateValue(current.config.title, context));
        const description = current.config.description
          ? String(interpolateValue(current.config.description, context))
          : undefined;
        const assigneeUserId =
          current.config.assigneeMode === 'static'
            ? current.config.assigneeUserId!
            : String(interpolateValue(current.config.assigneeTemplate ?? '', context));

        const { taskId } = await this.adapter.createTaskAndPause({
          runId,
          nodeId: current.id,
          taskTypeId: current.config.taskTypeId,
          assigneeUserId,
          title,
          description,
        });

        await this.adapter.recordNodeRun(runId, {
          nodeId: current.id,
          nodeType: 'task',
          status: 'PAUSED',
          input: { title, assigneeUserId, taskTypeId: current.config.taskTypeId },
          output: { taskId },
          attempt: 1,
        });

        await this.adapter.saveCheckpoint(runId, {
          status: 'WAITING_FOR_TASK',
          currentNodeId: current.id,
          context,
        });

        return { status: 'WAITING_FOR_TASK', context, taskId };
      }

      // Unexpected node type
      current = undefined;
    }

    await this.adapter.saveCheckpoint(runId, {
      status: 'COMPLETED',
      currentNodeId: null,
      context,
      output: lastOutput,
    });

    return { status: 'COMPLETED', context, output: lastOutput };
  }

  private findNextNode(
    graph: WorkflowGraph,
    sourceId: string,
    handle: EdgeSourceHandle,
  ): WorkflowNode | undefined {
    const edge: WorkflowEdge | undefined =
      graph.edges.find((e) => e.source === sourceId && e.sourceHandle === handle) ??
      (handle === 'default' ? graph.edges.find((e) => e.source === sourceId) : undefined);

    if (!edge) return undefined;
    return graph.nodes.find((n) => n.id === edge.target);
  }
}
