import type { WorkflowGraph } from '@flowforge/contracts';

export function summarizeNodeConfig(node: WorkflowGraph['nodes'][number]): string {
  if (node.type === 'condition') {
    const rules = node.config.rules
      .map((r) => `${r.left} ${r.operator} ${r.right ?? ''}`.trim())
      .join(` ${node.config.combinator} `);
    return rules || 'Condition rules';
  }
  if (node.type === 'outbound_webhook') {
    return `${node.config.method} ${node.config.url}`;
  }
  if (node.type === 'task') {
    return `Task: ${node.config.title}`;
  }
  return 'Inbound Webhook Trigger';
}

export interface GraphDiffResult {
  added: WorkflowGraph['nodes'];
  removed: WorkflowGraph['nodes'];
  modified: WorkflowGraph['nodes'];
  addedEdges: Array<{ id: string; text: string }>;
  removedEdges: Array<{ id: string; text: string }>;
  totalChanges: number;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return a === b;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i]));
  }
  if (typeof a === 'object') {
    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;
    const keysA = Object.keys(objA).filter((k) => objA[k] !== undefined);
    const keysB = Object.keys(objB).filter((k) => objB[k] !== undefined);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) => Object.prototype.hasOwnProperty.call(objB, k) && deepEqual(objA[k], objB[k]));
  }
  return false;
}

export function computeGraphDiff(current: WorkflowGraph, proposed: WorkflowGraph): GraphDiffResult {
  const currentById = new Map(current.nodes.map((n) => [n.id, n]));
  const proposedById = new Map(proposed.nodes.map((n) => [n.id, n]));
  const labelFor = (id: string) => proposedById.get(id)?.label ?? currentById.get(id)?.label ?? id;

  const added = proposed.nodes.filter((n) => !currentById.has(n.id));
  const removed = current.nodes.filter((n) => !proposedById.has(n.id));
  const modified = proposed.nodes.filter((n) => {
    const prev = currentById.get(n.id);
    if (!prev) return false;
    return (
      prev.label !== n.label ||
      prev.type !== n.type ||
      !deepEqual(prev.config, n.config)
    );
  });

  const edgeKey = (e: WorkflowGraph['edges'][number]) =>
    `${e.source}:${e.sourceHandle ?? 'default'}->${e.target}`;
  const currentEdgeKeys = new Set(current.edges.map(edgeKey));
  const proposedEdgeKeys = new Set(proposed.edges.map(edgeKey));

  const addedEdges = proposed.edges
    .filter((e) => !currentEdgeKeys.has(edgeKey(e)))
    .map((e) => ({
      id: e.id,
      text: `${labelFor(e.source)} ${e.sourceHandle && e.sourceHandle !== 'default' ? `[${e.sourceHandle}] ` : ''}→ ${labelFor(e.target)}`,
    }));
  const removedEdges = current.edges
    .filter((e) => !proposedEdgeKeys.has(edgeKey(e)))
    .map((e) => ({
      id: e.id,
      text: `${labelFor(e.source)} ${e.sourceHandle && e.sourceHandle !== 'default' ? `[${e.sourceHandle}] ` : ''}→ ${labelFor(e.target)}`,
    }));

  const totalChanges =
    added.length + removed.length + modified.length + addedEdges.length + removedEdges.length;

  return { added, removed, modified, addedEdges, removedEdges, totalChanges };
}
