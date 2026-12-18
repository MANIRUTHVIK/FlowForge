import { z } from 'zod';

export const NodePositionSchema = z.object({
  x: z.number(),
  y: z.number(),
});

export const ConditionOperatorSchema = z.enum([
  '==',
  '!=',
  '>',
  '>=',
  '<',
  '<=',
  'contains',
  'starts_with',
  'is_empty',
]);
export type ConditionOperator = z.infer<typeof ConditionOperatorSchema>;

export const ConditionRuleSchema = z.object({
  left: z.string().min(1),
  operator: ConditionOperatorSchema,
  right: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
});
export type ConditionRule = z.infer<typeof ConditionRuleSchema>;

export const ConditionConfigSchema = z.object({
  combinator: z.enum(['AND', 'OR']).default('AND'),
  rules: z.array(ConditionRuleSchema).min(1),
});
export type ConditionConfig = z.infer<typeof ConditionConfigSchema>;

export const HttpMethodSchema = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

export const OutboundWebhookConfigSchema = z.object({
  method: HttpMethodSchema.default('POST'),
  url: z.string().min(1),
  headers: z.record(z.string(), z.string()).default({}),
  body: z.unknown().optional(),
  timeoutMs: z.number().int().min(100).max(60000).default(5000),
  retryPolicy: z
    .object({
      maxAttempts: z.number().int().min(1).max(5).default(3),
      backoffMs: z.number().int().min(100).max(30000).default(1000),
    })
    .default({ maxAttempts: 3, backoffMs: 1000 }),
  onFailure: z.enum(['halt', 'route_failure']).default('halt'),
});
export type OutboundWebhookConfig = z.infer<typeof OutboundWebhookConfigSchema>;

export const TaskNodeConfigSchema = z.object({
  taskTypeId: z.string().uuid(),
  title: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  assigneeMode: z.enum(['static', 'dynamic']).default('static'),
  assigneeUserId: z.string().uuid().optional(),
  assigneeTemplate: z.string().optional(),
});
export type TaskNodeConfig = z.infer<typeof TaskNodeConfigSchema>;

export const TriggerNodeConfigSchema = z.object({
  description: z.string().max(500).optional(),
  samplePayload: z.record(z.string(), z.unknown()).optional(),
});
export type TriggerNodeConfig = z.infer<typeof TriggerNodeConfigSchema>;

export const TriggerNodeSchema = z.object({
  id: z.string().min(1),
  type: z.literal('trigger'),
  label: z.string().min(1).max(100).default('API Trigger'),
  position: NodePositionSchema.default({ x: 250, y: 50 }),
  config: TriggerNodeConfigSchema.default({}),
});

export const ConditionNodeSchema = z.object({
  id: z.string().min(1),
  type: z.literal('condition'),
  label: z.string().min(1).max(100),
  position: NodePositionSchema.default({ x: 250, y: 200 }),
  config: ConditionConfigSchema,
});

export const OutboundWebhookNodeSchema = z.object({
  id: z.string().min(1),
  type: z.literal('outbound_webhook'),
  label: z.string().min(1).max(100),
  position: NodePositionSchema.default({ x: 250, y: 350 }),
  config: OutboundWebhookConfigSchema,
});

export const TaskNodeSchema = z.object({
  id: z.string().min(1),
  type: z.literal('task'),
  label: z.string().min(1).max(100),
  position: NodePositionSchema.default({ x: 250, y: 500 }),
  config: TaskNodeConfigSchema,
});

export const WorkflowNodeSchema = z.discriminatedUnion('type', [
  TriggerNodeSchema,
  ConditionNodeSchema,
  OutboundWebhookNodeSchema,
  TaskNodeSchema,
]);
export type WorkflowNode = z.infer<typeof WorkflowNodeSchema>;

export const EdgeSourceHandleSchema = z.enum([
  'default',
  'true',
  'false',
  'success',
  'failure',
]);
export type EdgeSourceHandle = z.infer<typeof EdgeSourceHandleSchema>;

export const WorkflowEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  sourceHandle: EdgeSourceHandleSchema.default('default'),
});
export type WorkflowEdge = z.infer<typeof WorkflowEdgeSchema>;

export const WorkflowGraphSchema = z.object({
  nodes: z.array(WorkflowNodeSchema).min(1),
  edges: z.array(WorkflowEdgeSchema).default([]),
});
export type WorkflowGraph = z.infer<typeof WorkflowGraphSchema>;

export interface GraphValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Validates structural and semantic invariants of a workflow graph.
 * Used identically by the manual visual builder, API publish endpoint, and AI workflow generator.
 */
export function validateWorkflowGraph(
  graph: WorkflowGraph,
  options: { strictPublish?: boolean } = {},
): GraphValidationResult {
  const errors: string[] = [];
  const { strictPublish = false } = options;

  // 1. Unique node IDs & exactly 1 trigger node
  const nodeMap = new Map<string, WorkflowNode>();
  const triggers: WorkflowNode[] = [];
  for (const node of graph.nodes) {
    if (nodeMap.has(node.id)) {
      errors.push(`Duplicate node id: "${node.id}"`);
    } else {
      nodeMap.set(node.id, node);
    }
    if (node.type === 'trigger') {
      triggers.push(node);
    }
  }

  if (triggers.length !== 1) {
    errors.push(`Workflow must have exactly one trigger node (found ${triggers.length}).`);
  }

  // 2. Unique edge IDs, valid source/target references, no self-loops
  const edgeIds = new Set<string>();
  const outgoingByNode = new Map<string, WorkflowEdge[]>();

  for (const edge of graph.edges) {
    if (edgeIds.has(edge.id)) {
      errors.push(`Duplicate edge id: "${edge.id}"`);
    }
    edgeIds.add(edge.id);

    if (!nodeMap.has(edge.source)) {
      errors.push(`Edge "${edge.id}" references missing source node "${edge.source}".`);
    }
    if (!nodeMap.has(edge.target)) {
      errors.push(`Edge "${edge.id}" references missing target node "${edge.target}".`);
    }
    if (edge.source === edge.target) {
      errors.push(`Edge "${edge.id}" cannot connect node "${edge.source}" to itself.`);
    }

    const list = outgoingByNode.get(edge.source) ?? [];
    list.push(edge);
    outgoingByNode.set(edge.source, list);
  }

  // 3. Cycle detection (DAG check)
  const visitState = new Map<string, 'visiting' | 'visited'>();
  function hasCycle(nodeId: string): boolean {
    const state = visitState.get(nodeId);
    if (state === 'visiting') return true;
    if (state === 'visited') return false;
    visitState.set(nodeId, 'visiting');
    for (const edge of outgoingByNode.get(nodeId) ?? []) {
      if (nodeMap.has(edge.target) && hasCycle(edge.target)) {
        return true;
      }
    }
    visitState.set(nodeId, 'visited');
    return false;
  }

  for (const nodeId of nodeMap.keys()) {
    if (!visitState.has(nodeId) && hasCycle(nodeId)) {
      errors.push('Workflow graph contains a cycle; workflows must be a directed acyclic graph (DAG).');
      break;
    }
  }

  // 4. Node-specific config checks
  for (const node of graph.nodes) {
    if (node.type === 'task') {
      if (node.config.assigneeMode === 'static' && !node.config.assigneeUserId) {
        errors.push(`Task node "${node.label}" (${node.id}) requires assigneeUserId in static mode.`);
      }
      if (node.config.assigneeMode === 'dynamic' && !node.config.assigneeTemplate) {
        errors.push(`Task node "${node.label}" (${node.id}) requires assigneeTemplate in dynamic mode.`);
      }
    }
  }

  // 5. Strict publish checks
  if (strictPublish) {
    for (const node of graph.nodes) {
      const outgoing = outgoingByNode.get(node.id) ?? [];
      if (node.type === 'condition') {
        const hasTrue = outgoing.some((e) => e.sourceHandle === 'true');
        const hasFalse = outgoing.some((e) => e.sourceHandle === 'false');
        if (!hasTrue || !hasFalse) {
          errors.push(
            `Condition node "${node.label}" (${node.id}) must have both "true" and "false" branches connected before publishing.`,
          );
        }
      }
      if (node.type === 'outbound_webhook' && node.config.onFailure === 'route_failure') {
        const hasFailure = outgoing.some((e) => e.sourceHandle === 'failure');
        if (!hasFailure) {
          errors.push(
            `Outbound webhook node "${node.label}" (${node.id}) is set to route_failure but has no "failure" branch connected.`,
          );
        }
      }
    }

    // Reachability check from trigger node
    if (triggers.length === 1 && triggers[0]) {
      const reachable = new Set<string>();
      const queue = [triggers[0].id];
      while (queue.length > 0) {
        const curr = queue.shift()!;
        if (reachable.has(curr)) continue;
        reachable.add(curr);
        for (const edge of outgoingByNode.get(curr) ?? []) {
          if (nodeMap.has(edge.target)) queue.push(edge.target);
        }
      }
      for (const node of graph.nodes) {
        if (!reachable.has(node.id)) {
          errors.push(`Node "${node.label}" (${node.id}) is not reachable from the Trigger node.`);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
