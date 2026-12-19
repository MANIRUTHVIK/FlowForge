import { describe, expect, it, vi } from 'vitest';
import { validateWorkflowGraph, type WorkflowGraph } from '@flowforge/contracts';
import { evaluateCondition } from './condition.js';
import { WorkflowEngine, type EnginePersistenceAdapter, type NodeRunRecord } from './engine.js';
import { interpolateValue, type ExecutionContext } from './template.js';

function createInMemoryAdapter() {
  const nodeRuns: NodeRunRecord[] = [];
  const checkpoints: Array<{ status: string; currentNodeId: string | null }> = [];
  let taskCounter = 0;

  const adapter: EnginePersistenceAdapter = {
    async recordNodeRun(_runId, record) {
      nodeRuns.push(record);
    },
    async saveCheckpoint(_runId, state) {
      checkpoints.push({ status: state.status, currentNodeId: state.currentNodeId });
    },
    async createTaskAndPause() {
      taskCounter += 1;
      return { taskId: `task-${taskCounter}` };
    },
  };

  return { adapter, nodeRuns, checkpoints };
}

describe('Template Interpolation', () => {
  const ctx: ExecutionContext = {
    trigger: { payload: { email: 'alice@acme.test', amount: 1500, tags: ['vip', 'fast'] } },
    nodes: { wh_1: { output: { statusCode: 200, body: { approved: true } } } },
  };

  it('preserves native types for exact {{path}} expressions', () => {
    expect(interpolateValue('{{trigger.payload.amount}}', ctx)).toBe(1500);
    expect(interpolateValue('{{nodes.wh_1.output.body.approved}}', ctx)).toBe(true);
  });

  it('interpolates embedded strings and nested objects', () => {
    const res = interpolateValue(
      { msg: 'Order for {{trigger.payload.email}}', status: '{{nodes.wh_1.output.statusCode}}' },
      ctx,
    );
    expect(res).toEqual({ msg: 'Order for alice@acme.test', status: 200 });
  });
});

describe('Condition Expression Evaluation', () => {
  const ctx: ExecutionContext = {
    trigger: {
      payload: {
        amount: 250,
        email: 'vip-user@acme.test',
        notes: '',
        tier: 'pro',
      },
    },
    nodes: {},
  };

  it('evaluates numeric and equality operators', () => {
    expect(
      evaluateCondition(
        {
          combinator: 'AND',
          rules: [
            { left: '{{trigger.payload.amount}}', operator: '>=', right: 250 },
            { left: '{{trigger.payload.amount}}', operator: '<', right: 500 },
            { left: '{{trigger.payload.tier}}', operator: '==', right: 'pro' },
            { left: '{{trigger.payload.tier}}', operator: '!=', right: 'free' },
          ],
        },
        ctx,
      ),
    ).toBe(true);
  });

  it('evaluates contains, starts_with, and is_empty', () => {
    expect(
      evaluateCondition(
        {
          combinator: 'AND',
          rules: [
            { left: '{{trigger.payload.email}}', operator: 'starts_with', right: 'vip-' },
            { left: '{{trigger.payload.email}}', operator: 'contains', right: '@acme.test' },
            { left: '{{trigger.payload.notes}}', operator: 'is_empty' },
          ],
        },
        ctx,
      ),
    ).toBe(true);
  });

  it('evaluates OR combinator', () => {
    expect(
      evaluateCondition(
        {
          combinator: 'OR',
          rules: [
            { left: '{{trigger.payload.amount}}', operator: '>', right: 1000 },
            { left: '{{trigger.payload.tier}}', operator: '==', right: 'pro' },
          ],
        },
        ctx,
      ),
    ).toBe(true);
  });
});

describe('WorkflowEngine Graph Traversal & Task Pause/Resume', () => {
  const taskTypeId = '11111111-1111-1111-1111-111111111111';
  const userId = '22222222-2222-2222-2222-222222222222';

  const graph: WorkflowGraph = {
    nodes: [
      { id: 't1', type: 'trigger', label: 'Start', position: { x: 0, y: 0 }, config: {} },
      {
        id: 'c1',
        type: 'condition',
        label: 'High Value?',
        position: { x: 0, y: 100 },
        config: {
          combinator: 'AND',
          rules: [{ left: '{{trigger.payload.amount}}', operator: '>=', right: 100 }],
        },
      },
      {
        id: 'task1',
        type: 'task',
        label: 'Approve',
        position: { x: -100, y: 200 },
        config: {
          taskTypeId,
          title: 'Approve {{trigger.payload.id}}',
          assigneeMode: 'static',
          assigneeUserId: userId,
        },
      },
      {
        id: 'wh_true',
        type: 'outbound_webhook',
        label: 'Approved Webhook',
        position: { x: -100, y: 300 },
        config: {
          method: 'POST',
          url: 'https://example.test/approved',
          headers: {},
          body: { id: '{{trigger.payload.id}}', reviewerNote: '{{nodes.task1.output.note}}' },
          timeoutMs: 2000,
          retryPolicy: { maxAttempts: 1, backoffMs: 100 },
          onFailure: 'halt',
        },
      },
      {
        id: 'wh_false',
        type: 'outbound_webhook',
        label: 'Auto Webhook',
        position: { x: 100, y: 200 },
        config: {
          method: 'POST',
          url: 'https://example.test/auto',
          headers: {},
          timeoutMs: 2000,
          retryPolicy: { maxAttempts: 1, backoffMs: 100 },
          onFailure: 'halt',
        },
      },
    ],
    edges: [
      { id: 'e1', source: 't1', target: 'c1', sourceHandle: 'default' },
      { id: 'e2', source: 'c1', target: 'task1', sourceHandle: 'true' },
      { id: 'e3', source: 'c1', target: 'wh_false', sourceHandle: 'false' },
      { id: 'e4', source: 'task1', target: 'wh_true', sourceHandle: 'success' },
    ],
  };

  it('validates the graph strictly before publish', () => {
    expect(validateWorkflowGraph(graph, { strictPublish: true })).toEqual({
      valid: true,
      errors: [],
    });
  });

  it('pauses at Task Node and resumes down success branch when completed', async () => {
    const { adapter, nodeRuns } = createInMemoryAdapter();
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }));

    const engine = new WorkflowEngine(adapter, mockFetch);
    const paused = await engine.startRun('run-1', graph, { id: 'ORD-9', amount: 200 });

    expect(paused.status).toBe('WAITING_FOR_TASK');
    expect(paused.taskId).toBe('task-1');
    expect(mockFetch).not.toHaveBeenCalled();

    const completed = await engine.resumeFromTask(
      'run-1',
      graph,
      paused.context,
      'task1',
      'complete',
      { note: 'LGTM' },
    );

    expect(completed.status).toBe('COMPLETED');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(nodeRuns.some((r) => r.nodeId === 'wh_true' && r.status === 'COMPLETED')).toBe(true);
  });

  it('routes to false branch when condition evaluates to false', async () => {
    const { adapter, nodeRuns } = createInMemoryAdapter();
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({ auto: true }), { status: 200, headers: { 'content-type': 'application/json' } }));

    const engine = new WorkflowEngine(adapter, mockFetch);
    const result = await engine.startRun('run-2', graph, { id: 'ORD-10', amount: 25 });

    expect(result.status).toBe('COMPLETED');
    expect(mockFetch).toHaveBeenCalledWith('https://example.test/auto', expect.anything());
    expect(nodeRuns.some((r) => r.nodeId === 'wh_false' && r.status === 'COMPLETED')).toBe(true);
  });
});

describe('Idempotency Key Deduplication Helper', () => {
  it('deduplicates repeated trigger requests with the same (tenantId, workflowId, key)', async () => {
    const store = new Map<string, string>();
    async function acquireIdempotencyRun(
      tenantId: string,
      workflowId: string,
      key: string,
      createRun: () => Promise<string>,
    ): Promise<{ runId: string; deduplicated: boolean }> {
      const composite = `${tenantId}:${workflowId}:${key}`;
      const existing = store.get(composite);
      if (existing) return { runId: existing, deduplicated: true };
      const runId = await createRun();
      store.set(composite, runId);
      return { runId, deduplicated: false };
    }

    const first = await acquireIdempotencyRun('t1', 'w1', 'idem-123', async () => 'run-abc');
    const second = await acquireIdempotencyRun('t1', 'w1', 'idem-123', async () => 'run-xyz');

    expect(first).toEqual({ runId: 'run-abc', deduplicated: false });
    expect(second).toEqual({ runId: 'run-abc', deduplicated: true });
  });
});
