'use client';

import { create } from 'zustand';
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from '@xyflow/react';
import type { WorkflowGraph, WorkflowNode } from '@flowforge/contracts';
import { computeGraphDiff, summarizeNodeConfig, type GraphDiffResult } from '@/lib/workflow-diff';

export interface FlowNodeData extends Record<string, unknown> {
  label: string;
  nodeType: WorkflowNode['type'];
  config: WorkflowNode['config'];
  diffStatus?: 'added' | 'modified' | 'removed';
  previousLabel?: string;
  previousSummary?: string;
}

export interface AiPreviewState {
  baseline: WorkflowGraph;
  proposed: WorkflowGraph;
  wasDirty: boolean;
  mode: 'diff' | 'proposed';
  diff: GraphDiffResult;
  onAccept?: () => void;
  onReject?: () => void;
}

interface WorkflowEditorState {
  nodes: Node<FlowNodeData>[];
  edges: Edge[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  isDirty: boolean;
  aiPreview: AiPreviewState | null;
  loadGraph: (graph: WorkflowGraph) => void;
  onNodesChange: (changes: NodeChange<Node<FlowNodeData>>[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection) => void;
  selectNode: (id: string | null) => void;
  selectEdge: (id: string | null) => void;
  addNode: (nodeType: WorkflowNode['type'], defaultTaskTypeId?: string) => void;
  arrangeNodes: () => void;
  updateNodeData: (id: string, patch: Partial<FlowNodeData>) => void;
  deleteNode: (id: string) => void;
  deleteEdge: (id: string) => void;
  toWorkflowGraph: () => WorkflowGraph;
  markClean: () => void;
  startAiPreview: (
    proposed: WorkflowGraph,
    callbacks?: { onAccept?: () => void; onReject?: () => void },
  ) => void;
  setAiPreviewMode: (mode: 'diff' | 'proposed') => void;
  acceptAiPreview: () => void;
  rejectAiPreview: () => void;
}

function computeTidyLayout(nodes: Node<FlowNodeData>[], edges: Edge[]): Node<FlowNodeData>[] {
  if (nodes.length === 0) return nodes;

  const incomingCount = new Map<string, number>();
  const outgoing = new Map<string, Edge[]>();
  for (const n of nodes) {
    incomingCount.set(n.id, 0);
    outgoing.set(n.id, []);
  }
  for (const e of edges) {
    incomingCount.set(e.target, (incomingCount.get(e.target) ?? 0) + 1);
    const list = outgoing.get(e.source);
    if (list) list.push(e);
  }

  const handleOrder = (h?: string | null) => {
    if (h === 'true' || h === 'success' || h === 'default' || !h) return 0;
    return 1;
  };

  const roots = nodes
    .filter((n) => n.data.nodeType === 'trigger' || (incomingCount.get(n.id) ?? 0) === 0)
    .map((n) => n.id);
  if (roots.length === 0) roots.push(nodes[0].id);

  const depth = new Map<string, number>();
  const queue: string[] = [];
  for (const r of roots) {
    depth.set(r, 0);
    queue.push(r);
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const d = depth.get(curr) ?? 0;
    const outs = [...(outgoing.get(curr) ?? [])].sort(
      (a, b) => handleOrder(a.sourceHandle) - handleOrder(b.sourceHandle),
    );
    for (const e of outs) {
      if (!depth.has(e.target)) {
        depth.set(e.target, d + 1);
        queue.push(e.target);
      }
    }
  }

  let maxDepth = 0;
  for (const d of depth.values()) maxDepth = Math.max(maxDepth, d);
  for (const n of nodes) {
    if (!depth.has(n.id)) {
      maxDepth += 1;
      depth.set(n.id, maxDepth);
    }
  }

  const levels = new Map<number, Node<FlowNodeData>[]>();
  for (const n of nodes) {
    const d = depth.get(n.id) ?? 0;
    const list = levels.get(d) ?? [];
    list.push(n);
    levels.set(d, list);
  }

  const LEVEL_Y = 220;
  const GAP_X = 310;
  const CENTER_X = 360;
  const positioned = new Map<string, { x: number; y: number }>();

  for (const [d, group] of levels.entries()) {
    const startX = CENTER_X - ((group.length - 1) * GAP_X) / 2;
    group.forEach((n, idx) => {
      positioned.set(n.id, { x: Math.round(startX + idx * GAP_X), y: 80 + d * LEVEL_Y });
    });
  }

  return nodes.map((n) => ({
    ...n,
    position: positioned.get(n.id) ?? n.position,
  }));
}

function hasOverlappingNodes(nodes: Node<FlowNodeData>[]): boolean {
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const dx = Math.abs(nodes[i].position.x - nodes[j].position.x);
      const dy = Math.abs(nodes[i].position.y - nodes[j].position.y);
      if (dx < 265 && dy < 180) return true;
    }
  }
  return false;
}

function graphToFlow(
  graph: WorkflowGraph,
  diffMap?: Map<string, 'added' | 'modified' | 'removed'>,
): { nodes: Node<FlowNodeData>[]; edges: Edge[] } {
  const rawNodes: Node<FlowNodeData>[] = graph.nodes.map((n) => ({
    id: n.id,
    type: 'workflowNode',
    position: n.position ?? { x: 250, y: 100 },
    data: {
      label: n.label,
      nodeType: n.type,
      config: n.config,
      diffStatus: diffMap?.get(n.id),
    },
  }));
  const edges: Edge[] = graph.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle ?? 'default',
    label: e.sourceHandle && e.sourceHandle !== 'default' ? e.sourceHandle : undefined,
    animated: true,
  }));
  const missingPositions = graph.nodes.some((n) => !n.position);
  const nodes =
    missingPositions || hasOverlappingNodes(rawNodes)
      ? computeTidyLayout(rawNodes, edges)
      : rawNodes;
  return { nodes, edges };
}

function buildPreviewFlow(
  baseline: WorkflowGraph,
  proposed: WorkflowGraph,
  diff: GraphDiffResult,
  mode: 'diff' | 'proposed',
): { nodes: Node<FlowNodeData>[]; edges: Edge[] } {
  const diffMap = new Map<string, 'added' | 'modified' | 'removed'>();
  for (const n of diff.added) diffMap.set(n.id, 'added');
  for (const n of diff.modified) diffMap.set(n.id, 'modified');
  if (mode === 'diff') {
    for (const n of diff.removed) diffMap.set(n.id, 'removed');
  }

  const edgeKey = (e: WorkflowGraph['edges'][number]) =>
    `${e.source}:${e.sourceHandle ?? 'default'}->${e.target}`;
  const baseEdgeKeys = new Set(baseline.edges.map(edgeKey));
  const propEdgeKeys = new Set(proposed.edges.map(edgeKey));

  const baseById = new Map(baseline.nodes.map((n) => [n.id, n]));
  const mergedNodesInput =
    mode === 'diff' ? [...proposed.nodes, ...diff.removed] : [...proposed.nodes];

  const rawNodes: Node<FlowNodeData>[] = mergedNodesInput.map((n) => {
    const status = diffMap.get(n.id);
    const prevNode = status === 'modified' ? baseById.get(n.id) : undefined;
    return {
      id: n.id,
      type: 'workflowNode',
      position: n.position ?? { x: 250, y: 100 },
      data: {
        label: n.label,
        nodeType: n.type,
        config: n.config,
        diffStatus: status,
        previousLabel: prevNode && prevNode.label !== n.label ? prevNode.label : undefined,
        previousSummary: prevNode ? summarizeNodeConfig(prevNode) : undefined,
      },
    };
  });

  const proposedEdges: Edge[] = proposed.edges.map((e) => {
    const isAdded = !baseEdgeKeys.has(edgeKey(e));
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? 'default',
      label: e.sourceHandle && e.sourceHandle !== 'default' ? e.sourceHandle : undefined,
      animated: true,
      style: isAdded
        ? { stroke: '#10b981', strokeWidth: 2.25, strokeDasharray: '6 4' }
        : undefined,
    };
  });

  const removedEdges: Edge[] =
    mode === 'diff'
      ? baseline.edges
          .filter((e) => !propEdgeKeys.has(edgeKey(e)))
          .map((e) => ({
            id: `rem-${e.id}`,
            source: e.source,
            target: e.target,
            sourceHandle: e.sourceHandle ?? 'default',
            label: e.sourceHandle && e.sourceHandle !== 'default' ? e.sourceHandle : undefined,
            animated: false,
            style: { stroke: '#f43f5e', strokeWidth: 1.75, strokeDasharray: '5 5', opacity: 0.45 },
          }))
      : [];

  const edges = [...proposedEdges, ...removedEdges];
  const missingPositions = mergedNodesInput.some((n) => !n.position);
  const nodes =
    missingPositions || hasOverlappingNodes(rawNodes)
      ? computeTidyLayout(rawNodes, edges)
      : rawNodes;

  return { nodes, edges };
}

export const useWorkflowEditorStore = create<WorkflowEditorState>((set, get) => ({
  nodes: [],
  edges: [],
  selectedNodeId: null,
  selectedEdgeId: null,
  isDirty: false,
  aiPreview: null,

  loadGraph(graph) {
    const { nodes, edges } = graphToFlow(graph);
    set({ nodes, edges, selectedNodeId: null, selectedEdgeId: null, isDirty: false, aiPreview: null });
  },

  onNodesChange(changes) {
    const hasRealEdit = changes.some(
      (c) => c.type === 'add' || c.type === 'remove' || (c.type === 'position' && c.dragging),
    );
    set((state) => ({
      nodes: applyNodeChanges(changes, state.nodes),
      isDirty: state.isDirty || hasRealEdit,
    }));
  },

  onEdgesChange(changes) {
    const hasRealEdit = changes.some((c) => c.type === 'add' || c.type === 'remove');
    set((state) => ({
      edges: applyEdgeChanges(changes, state.edges),
      isDirty: state.isDirty || hasRealEdit,
    }));
  },

  onConnect(connection) {
    const handle = connection.sourceHandle ?? 'default';
    set((state) => ({
      edges: addEdge(
        {
          ...connection,
          id: `edge_${Date.now()}`,
          sourceHandle: handle,
          label: handle !== 'default' ? handle : undefined,
          animated: true,
        },
        state.edges,
      ),
      isDirty: true,
    }));
  },

  selectNode(id) {
    set({ selectedNodeId: id, selectedEdgeId: id ? null : get().selectedEdgeId });
  },

  selectEdge(id) {
    set({ selectedEdgeId: id, selectedNodeId: id ? null : get().selectedNodeId });
  },

  addNode(nodeType, defaultTaskTypeId) {
    const id = `${nodeType}_${Date.now().toString().slice(-5)}`;
    const offset = get().nodes.length * 40;
    let config: WorkflowNode['config'];
    let label = 'New Node';

    if (nodeType === 'condition') {
      label = 'Condition';
      config = {
        combinator: 'AND',
        rules: [{ left: '{{trigger.payload.amount}}', operator: '>=', right: 100 }],
      };
    } else if (nodeType === 'outbound_webhook') {
      label = 'Outbound Webhook';
      config = {
        method: 'POST',
        url: 'https://httpbin.org/post',
        headers: { 'Content-Type': 'application/json' },
        body: { payload: '{{trigger.payload}}' },
        timeoutMs: 5000,
        retryPolicy: { maxAttempts: 2, backoffMs: 500 },
        onFailure: 'halt',
      };
    } else if (nodeType === 'task') {
      label = 'Human Task';
      config = {
        taskTypeId: defaultTaskTypeId ?? '00000000-0000-0000-0000-000000000000',
        title: 'Review request',
        assigneeMode: 'static',
      };
    } else {
      label = 'API Trigger';
      config = {};
    }

    const newNode: Node<FlowNodeData> = {
      id,
      type: 'workflowNode',
      position: { x: 240 + (offset % 120), y: 120 + offset },
      data: { label, nodeType, config },
    };

    set((state) => ({
      nodes: [...state.nodes, newNode],
      selectedNodeId: id,
      isDirty: true,
    }));
  },

  arrangeNodes() {
    set((state) => ({
      nodes: computeTidyLayout(state.nodes, state.edges),
      isDirty: true,
    }));
  },

  updateNodeData(id, patch) {
    set((state) => ({
      nodes: state.nodes.map((n) =>
        n.id === id ? { ...n, data: { ...n.data, ...patch } } : n,
      ),
      isDirty: true,
    }));
  },

  deleteNode(id) {
    set((state) => ({
      nodes: state.nodes.filter((n) => n.id !== id),
      edges: state.edges.filter((e) => e.source !== id && e.target !== id),
      selectedNodeId: state.selectedNodeId === id ? null : state.selectedNodeId,
      isDirty: true,
    }));
  },

  deleteEdge(id) {
    set((state) => ({
      edges: state.edges.filter((e) => e.id !== id),
      selectedEdgeId: state.selectedEdgeId === id ? null : state.selectedEdgeId,
      isDirty: true,
    }));
  },

  toWorkflowGraph() {
    const state = get();
    const nodes: WorkflowNode[] = state.nodes.map((n) => ({
      id: n.id,
      type: n.data.nodeType,
      label: n.data.label,
      position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
      config: n.data.config as never,
    }));
    const edges = state.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: ((e.sourceHandle as string) || 'default') as
        | 'default'
        | 'true'
        | 'false'
        | 'success'
        | 'failure',
    }));
    return { nodes, edges };
  },

  markClean() {
    set({ isDirty: false });
  },

  startAiPreview(proposed, callbacks) {
    const state = get();
    const baseline = state.aiPreview ? state.aiPreview.baseline : state.toWorkflowGraph();
    const wasDirty = state.aiPreview ? state.aiPreview.wasDirty : state.isDirty;
    const diff = computeGraphDiff(baseline, proposed);
    const { nodes, edges } = buildPreviewFlow(baseline, proposed, diff, 'diff');
    set({
      nodes,
      edges,
      selectedNodeId: null,
      selectedEdgeId: null,
      aiPreview: {
        baseline,
        proposed,
        wasDirty,
        mode: 'diff',
        diff,
        onAccept: callbacks?.onAccept,
        onReject: callbacks?.onReject,
      },
    });
  },

  setAiPreviewMode(mode) {
    const preview = get().aiPreview;
    if (!preview) return;
    const { nodes, edges } = buildPreviewFlow(preview.baseline, preview.proposed, preview.diff, mode);
    set({
      nodes,
      edges,
      aiPreview: { ...preview, mode },
    });
  },

  acceptAiPreview() {
    const preview = get().aiPreview;
    if (!preview) return;
    const { nodes, edges } = graphToFlow(preview.proposed);
    set({
      nodes,
      edges,
      selectedNodeId: null,
      selectedEdgeId: null,
      isDirty: true,
      aiPreview: null,
    });
    preview.onAccept?.();
  },

  rejectAiPreview() {
    const preview = get().aiPreview;
    if (!preview) return;
    const { nodes, edges } = graphToFlow(preview.baseline);
    set({
      nodes,
      edges,
      selectedNodeId: null,
      selectedEdgeId: null,
      isDirty: preview.wasDirty,
      aiPreview: null,
    });
    preview.onReject?.();
  },
}));
