'use client';

import '@xyflow/react/dist/style.css';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Background, BackgroundVariant, Controls, MiniMap, ReactFlow } from '@xyflow/react';
import {
  ArrowUpRight,
  Check,
  CheckSquare,
  Copy,
  Eye,
  GitFork,
  Globe,
  LayoutGrid,
  PanelRightClose,
  PanelRightOpen,
  Play,
  RefreshCw,
  Rocket,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { WorkflowGraph } from '@flowforge/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { API_BASE_URL, apiRequest } from '@/lib/api-client';
import { computeGraphDiff } from '@/lib/workflow-diff';
import { useWorkflowEditorStore } from '@/store/workflow-editor-store';
import { AiAssistantDrawer } from './_components/ai-assistant-drawer';
import { NodeInspector } from './_components/node-inspector';
import { WorkflowDiffCard } from './_components/workflow-diff-card';
import { WorkflowCanvasNode } from './_components/workflow-node';

const nodeTypes = { workflowNode: WorkflowCanvasNode };

interface WorkflowDetailResponse {
  workflow: {
    id: string;
    name: string;
    webhookToken: string;
    webhookSigningSecret: string;
    publishedVersionId: string | null;
  };
  draft: { id: string; versionNumber: number; graphJson: WorkflowGraph };
  versions: Array<{
    id: string;
    versionNumber: number;
    isPublished: boolean;
    publishedAt: string | null;
  }>;
}

export default function WorkflowBuilderPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const workflowId = params.id;
  const queryClient = useQueryClient();

  const {
    nodes,
    edges,
    loadGraph,
    onNodesChange,
    onEdgesChange,
    onConnect,
    selectNode,
    selectedNodeId,
    selectedEdgeId,
    selectEdge,
    deleteNode,
    deleteEdge,
    addNode,
    arrangeNodes,
    toWorkflowGraph,
    isDirty,
    markClean,
    aiPreview,
    setAiPreviewMode,
    acceptAiPreview,
    rejectAiPreview,
  } = useWorkflowEditorStore();

  const [rightTab, setRightTab] = useState<'inspector' | 'trigger' | 'ai'>('inspector');
  const [drawerOpen, setDrawerOpen] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= 1024,
  );
  const [showSecretModal, setShowSecretModal] = useState(false);
  const [pendingLeaveHref, setPendingLeaveHref] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'save_draft' }
    | { type: 'publish' }
    | { type: 'rotate_secret' }
    | { type: 'rollback'; versionId: string; versionNumber: number }
    | null
  >(null);
  const [copiedField, setCopiedField] = useState<'url' | 'secret' | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [lastTestResult, setLastTestResult] = useState<{
    ok: boolean;
    runId?: string;
    status: string;
    message?: string;
    timestamp: string;
  } | null>(null);

  function showToast(type: 'success' | 'error', text: string) {
    setToast({ type, text });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }
  const [testPayload, setTestPayload] = useState('{\n  "orderId": "ORD-2026",\n  "amount": 1500,\n  "email": "demo@acme.test"\n}');

  const { data: wfRes } = useQuery({
    queryKey: ['workflow', workflowId],
    queryFn: () => apiRequest<WorkflowDetailResponse>(`/api/v1/workflows/${workflowId}`),
  });

  const { data: taskTypesRes } = useQuery({
    queryKey: ['task-types'],
    queryFn: () => apiRequest<Array<{ id: string; name: string }>>('/api/v1/task-types'),
  });

  const { data: usersRes } = useQuery({
    queryKey: ['tenant-users'],
    queryFn: () => apiRequest<Array<{ id: string; name: string; email: string }>>('/api/v1/tenant/users'),
  });

  useEffect(() => {
    if (wfRes?.data?.draft?.graphJson) {
      loadGraph(wfRes.data.draft.graphJson);
    }
  }, [wfRes?.data?.draft?.id, loadGraph]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/workflows/${workflowId}`, {
        method: 'PATCH',
        body: JSON.stringify({ graph: toWorkflowGraph() }),
      }),
    onSuccess: (res) => {
      if (res.success) {
        markClean();
        showToast('success', 'Draft saved successfully.');
        queryClient.invalidateQueries({ queryKey: ['workflow', workflowId] });
      } else {
        showToast('error', `Save failed: ${res.message ?? res.error ?? 'Unknown error'}`);
      }
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Save failed');
    },
  });

  const publishMutation = useMutation({
    mutationFn: async () => {
      const saveRes = await apiRequest(`/api/v1/workflows/${workflowId}`, {
        method: 'PATCH',
        body: JSON.stringify({ graph: toWorkflowGraph() }),
      });
      if (!saveRes.success) return saveRes;
      return apiRequest(`/api/v1/workflows/${workflowId}/publish`, { method: 'POST' });
    },
    onSuccess: (res) => {
      if (res.success) {
        markClean();
        showToast('success', 'Workflow published live!');
        queryClient.invalidateQueries({ queryKey: ['workflow', workflowId] });
      } else {
        showToast('error', `Publish failed: ${res.message ?? res.error ?? 'Invalid graph'}`);
      }
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Publish failed');
    },
  });

  const rollbackMutation = useMutation({
    mutationFn: (versionId: string) =>
      apiRequest(`/api/v1/workflows/${workflowId}/rollback/${versionId}`, { method: 'POST' }),
    onSuccess: (res) => {
      if (res.success) {
        showToast('success', res.message ?? 'Rolled back to selected version.');
        queryClient.invalidateQueries({ queryKey: ['workflow', workflowId] });
      } else {
        showToast('error', res.message ?? res.error ?? 'Rollback failed');
      }
    },
  });

  const rotateSecretMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/workflows/${workflowId}/rotate-webhook-secret`, { method: 'POST' }),
    onSuccess: (res) => {
      if (res.success) {
        showToast('success', 'Webhook signing secret rotated.');
        queryClient.invalidateQueries({ queryKey: ['workflow', workflowId] });
      } else {
        showToast('error', res.message ?? res.error ?? 'Rotate failed');
      }
    },
  });

  async function signPayloadHmac(body: string, secret: string): Promise<string> {
    const enc = new TextEncoder();
    const key = await window.crypto.subtle.importKey(
      'raw',
      enc.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const sigBuf = await window.crypto.subtle.sign('HMAC', key, enc.encode(body));
    return Array.from(new Uint8Array(sigBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function generateTestPayload(mode: 'pass' | 'fail') {
    const result: Record<string, unknown> = {};
    const setNested = (path: string, val: unknown) => {
      const parts = path.split('.');
      let cur: Record<string, unknown> = result;
      for (let i = 0; i < parts.length - 1; i++) {
        const key = parts[i];
        if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {};
        cur = cur[key] as Record<string, unknown>;
      }
      cur[parts[parts.length - 1]] = val;
    };

    const condNodes = nodes.filter((n) => n.data.nodeType === 'condition');
    let ruleIndex = 0;

    for (const cn of condNodes) {
      const cfg = cn.data.config as {
        rules?: Array<{ left?: string; operator?: string; right?: unknown }>;
      };
      for (const r of cfg.rules ?? []) {
        const match =
          typeof r.left === 'string'
            ? r.left.match(/\{\{\s*trigger\.payload\.([a-zA-Z0-9_.]+)\s*\}\}/)
            : null;
        if (!match) continue;
        const fieldPath = match[1];
        const op = r.operator ?? '==';
        const right = r.right;
        const shouldFail = mode === 'fail' && ruleIndex === 0;
        ruleIndex += 1;

        let value: unknown;
        if (op === '>') {
          const n = Number(right) || 0;
          value = shouldFail ? n - 1 : n + 1;
        } else if (op === '>=') {
          const n = Number(right) || 0;
          value = shouldFail ? n - 1 : n;
        } else if (op === '<') {
          const n = Number(right) || 0;
          value = shouldFail ? n + 1 : n - 1;
        } else if (op === '<=') {
          const n = Number(right) || 0;
          value = shouldFail ? n + 1 : n;
        } else if (op === 'contains') {
          const s = String(right ?? 'value');
          value = shouldFail
            ? 'invalid_value'
            : s === '@'
              ? 'demo@acme.test'
              : `sample_${s}`;
        } else if (op === 'starts_with') {
          const s = String(right ?? 'pre');
          value = shouldFail ? `other_${s}` : `${s}_sample`;
        } else if (op === 'is_empty') {
          value = shouldFail ? 'non_empty' : '';
        } else if (op === '!=') {
          value = shouldFail
            ? right ?? ''
            : typeof right === 'number'
              ? right + 1
              : fieldPath.toLowerCase().includes('email')
                ? 'demo@acme.test'
                : 'Ruthvik';
        } else {
          value = shouldFail
            ? typeof right === 'number'
              ? right + 1
              : 'mismatch'
            : right ?? 'sample';
        }

        setNested(fieldPath, value);
      }
    }

    if (Object.keys(result).length === 0) {
      showToast('error', 'No {{trigger.payload.*}} rules found in condition nodes.');
      return;
    }

    setTestPayload(JSON.stringify(result, null, 2));
    showToast(
      'success',
      mode === 'pass'
        ? 'Generated passing (TRUE) test payload from conditions.'
        : 'Generated failing (FALSE) test payload from conditions.',
    );
  }

  async function handleTestTrigger() {
    const wfData = wfRes?.data?.workflow;
    if (!wfData?.webhookToken) return;
    showToast('success', 'Triggering workflow...');
    try {
      const parsed = JSON.parse(testPayload);
      const bodyStr = JSON.stringify(parsed);
      const signature = await signPayloadHmac(bodyStr, wfData.webhookSigningSecret);
      const res = await fetch(
        `${API_BASE_URL}/api/v1/webhooks/${wfData.webhookToken}?mode=sync`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Webhook-Signature': signature,
          },
          body: bodyStr,
        },
      );
      const json = await res.json();
      if (!res.ok || json.success === false || (typeof json.statusCode === 'number' && json.statusCode >= 400)) {
        const msg = json.message ?? json.error ?? 'Internal server error';
        setLastTestResult({
          ok: false,
          status: `ERROR ${res.status}`,
          message: msg,
          timestamp: new Date().toLocaleTimeString(),
        });
        showToast('error', `Trigger failed (${res.status}): ${msg}`);
        return;
      }
      const runData = json.data as { runId?: string; id?: string; status?: string } | undefined;
      const runId = runData?.runId ?? runData?.id;
      const status = runData?.status ?? 'TRIGGERED';
      setLastTestResult({
        ok: true,
        runId,
        status,
        timestamp: new Date().toLocaleTimeString(),
      });
      showToast('success', `Trigger succeeded (${status})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid JSON';
      setLastTestResult({
        ok: false,
        status: 'CLIENT ERROR',
        message: msg,
        timestamp: new Date().toLocaleTimeString(),
      });
      showToast('error', `Trigger error: ${msg}`);
    }
  }

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const inInput =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!confirmAction && !pendingLeaveHref && !showSecretModal) {
          setConfirmAction({ type: 'save_draft' });
        }
        return;
      }

      if (inInput) return;

      if (e.key === 'Escape') {
        if (showSecretModal) {
          setShowSecretModal(false);
        } else if (aiPreview) {
          rejectAiPreview();
        } else {
          selectNode(null);
          selectEdge(null);
        }
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && !aiPreview) {
        if (selectedEdgeId) {
          e.preventDefault();
          deleteEdge(selectedEdgeId);
        } else if (selectedNodeId) {
          const selectedNode = nodes.find((n) => n.id === selectedNodeId);
          if (selectedNode && selectedNode.data.nodeType !== 'trigger') {
            e.preventDefault();
            deleteNode(selectedNodeId);
          }
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    aiPreview,
    confirmAction,
    deleteEdge,
    deleteNode,
    nodes,
    pendingLeaveHref,
    rejectAiPreview,
    selectEdge,
    selectNode,
    selectedEdgeId,
    selectedNodeId,
    showSecretModal,
  ]);

  const wf = wfRes?.data?.workflow;
  const defaultTaskTypeId = taskTypesRes?.data?.[0]?.id;

  const hasUnsaved = isDirty || Boolean(aiPreview);

  useEffect(() => {
    if (!hasUnsaved) return;
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = '';
    }
    function handleLinkClick(e: MouseEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as HTMLElement | null)?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || !href.startsWith('/') || href === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setPendingLeaveHref(href);
    }
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('click', handleLinkClick, true);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('click', handleLinkClick, true);
    };
  }, [hasUnsaved]);

  const draftDiff = useMemo(() => {
    if (confirmAction?.type !== 'save_draft' && confirmAction?.type !== 'publish') return null;
    const saved = wfRes?.data?.draft?.graphJson;
    if (!saved) return null;
    return computeGraphDiff(saved, toWorkflowGraph());
  }, [confirmAction?.type, wfRes?.data?.draft?.graphJson, toWorkflowGraph]);

  const activeVersion = (wfRes?.data?.versions ?? []).find((v) => v.id === wf?.publishedVersionId);

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      {/* Floating Glass Top Toolbar */}
      <div className="mx-3 mt-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white bg-white/85 px-4 py-2.5 backdrop-blur-2xl ring-1 ring-neutral-950/[0.06] shadow-[0_8px_30px_rgb(0,0,0,0.04),inset_0_1px_0_0_rgba(255,255,255,0.9)]">
        <div className="flex items-center gap-2.5">
          <h1 className="text-sm font-semibold tracking-tight text-neutral-950">
            {wf?.name ?? 'Workflow Builder'}
          </h1>
          {wfRes?.data?.draft && (
            <Badge variant="outline">v{wfRes.data.draft.versionNumber} Draft</Badge>
          )}
          {activeVersion && (
            <Badge variant="success">Live v{activeVersion.versionNumber}</Badge>
          )}
          {isDirty && <Badge variant="warning">Unsaved changes</Badge>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedEdgeId && (
            <Button
              size="sm"
              variant="destructive"
              onClick={() => deleteEdge(selectedEdgeId)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove Connection
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => setConfirmAction({ type: 'save_draft' })}>
            <Save className="h-3.5 w-3.5" />
            Save Draft
          </Button>
          <Button size="sm" onClick={() => setConfirmAction({ type: 'publish' })}>
            <Rocket className="h-3.5 w-3.5" />
            Publish
          </Button>
          <button
            type="button"
            title={drawerOpen ? 'Collapse right panel' : 'Expand right panel'}
            onClick={() => setDrawerOpen((o) => !o)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200/80 bg-white/80 text-neutral-600 hover:bg-neutral-950/[0.05] hover:text-neutral-950 cursor-pointer transition-colors"
          >
            {drawerOpen ? (
              <PanelRightClose className="h-4 w-4" />
            ) : (
              <PanelRightOpen className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Main Workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="relative flex-1 overflow-hidden">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_e, n) => {
              selectNode(n.id);
              setRightTab('inspector');
              setDrawerOpen(true);
            }}
            onEdgeClick={(_e, edge) => selectEdge(edge.id)}
            onPaneClick={() => {
              selectNode(null);
              selectEdge(null);
            }}
            defaultEdgeOptions={{
              type: 'smoothstep',
              style: { stroke: '#737373', strokeWidth: 1.75 },
            }}
            connectionLineStyle={{ stroke: '#0a0a0a', strokeWidth: 2 }}
            fitView
            fitViewOptions={{ padding: 0.3, maxZoom: 0.85 }}
            minZoom={0.35}
            maxZoom={1.5}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={20}
              size={1.5}
              color="rgba(10, 10, 10, 0.24)"
            />
            <Controls
              position="top-left"
              className="!rounded-xl !border !border-white !bg-white/90 !backdrop-blur-xl !ring-1 !ring-neutral-950/[0.08] !shadow-lg [&>button]:!border-neutral-950/[0.06] [&>button]:!bg-transparent [&>button]:!text-neutral-700 hover:[&>button]:!bg-neutral-950/[0.06]"
            />
            <MiniMap
              position="bottom-left"
              style={{ width: 136, height: 88 }}
              className="!overflow-hidden !rounded-xl !border !border-white !bg-white/85 !backdrop-blur-xl !ring-1 !ring-neutral-950/[0.08] !shadow-lg"
              maskColor="rgba(245, 245, 244, 0.7)"
              nodeBorderRadius={10}
              nodeStrokeWidth={2}
              nodeStrokeColor={(n) => (n.selected ? '#0a0a0a' : '#a3a3a3')}
              nodeColor={(n) => (n.selected ? '#171717' : '#e5e5e5')}
            />
          </ReactFlow>

          {/* Floating Top-Center Node Palette */}
          <div className="absolute top-4 left-1/2 z-20 -translate-x-1/2 flex items-center gap-1.5 rounded-2xl border border-white bg-white/92 p-1.5 backdrop-blur-2xl ring-1 ring-neutral-950/[0.1] shadow-[0_14px_40px_rgba(0,0,0,0.12),inset_0_1px_0_0_rgba(255,255,255,0.95)]">
            <span className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
              Add Node
            </span>
            <button
              type="button"
              onClick={() => addNode('condition')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-950/[0.06] bg-neutral-950/[0.03] px-3 py-1.5 text-xs font-medium text-neutral-800 hover:border-neutral-950 hover:bg-neutral-950 hover:text-white cursor-pointer transition-all"
            >
              <GitFork className="h-3.5 w-3.5 text-amber-600" />
              Condition
            </button>
            <button
              type="button"
              onClick={() => addNode('outbound_webhook')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-950/[0.06] bg-neutral-950/[0.03] px-3 py-1.5 text-xs font-medium text-neutral-800 hover:border-neutral-950 hover:bg-neutral-950 hover:text-white cursor-pointer transition-all"
            >
              <Globe className="h-3.5 w-3.5 text-neutral-600" />
              Webhook
            </button>
            <button
              type="button"
              onClick={() => addNode('task', defaultTaskTypeId)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-950/[0.06] bg-neutral-950/[0.03] px-3 py-1.5 text-xs font-medium text-neutral-800 hover:border-neutral-950 hover:bg-neutral-950 hover:text-white cursor-pointer transition-all"
            >
              <CheckSquare className="h-3.5 w-3.5 text-emerald-600" />
              Task
            </button>
            <div className="mx-0.5 h-4 w-px bg-neutral-950/10" />
            <button
              type="button"
              onClick={arrangeNodes}
              title="Auto-arrange nodes cleanly"
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-950/[0.06] bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:border-neutral-950 hover:bg-neutral-950 hover:text-white cursor-pointer transition-all"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Arrange
            </button>
          </div>

          {/* Floating Bottom-Center AI Diff Review Bar */}
          {aiPreview && (
            <div className="absolute bottom-5 left-1/2 z-30 -translate-x-1/2 flex flex-wrap items-center gap-3 rounded-2xl border border-white bg-white/92 px-3.5 py-2 backdrop-blur-2xl ring-1 ring-neutral-950/[0.1] shadow-[0_14px_40px_rgba(0,0,0,0.14),inset_0_1px_0_0_rgba(255,255,255,0.95)]">
              <div className="flex items-center gap-2 text-xs">
                <Sparkles className="h-3.5 w-3.5 text-neutral-950" />
                <span className="font-semibold text-neutral-950">AI Preview</span>
                <div className="flex items-center gap-1.5 font-mono text-[11px]">
                  {aiPreview.diff.added.length + aiPreview.diff.addedEdges.length > 0 && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700 ring-1 ring-emerald-200">
                      +{aiPreview.diff.added.length + aiPreview.diff.addedEdges.length}
                    </span>
                  )}
                  {aiPreview.diff.modified.length > 0 && (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700 ring-1 ring-amber-200">
                      ~{aiPreview.diff.modified.length}
                    </span>
                  )}
                  {aiPreview.diff.removed.length + aiPreview.diff.removedEdges.length > 0 && (
                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700 ring-1 ring-rose-200">
                      −{aiPreview.diff.removed.length + aiPreview.diff.removedEdges.length}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center rounded-xl bg-neutral-950/[0.05] p-0.5 text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setAiPreviewMode('diff')}
                  className={`rounded-lg px-2.5 py-1 transition-all cursor-pointer ${
                    aiPreview.mode === 'diff'
                      ? 'bg-neutral-950 text-white shadow-xs'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  Diff
                </button>
                <button
                  type="button"
                  onClick={() => setAiPreviewMode('proposed')}
                  className={`rounded-lg px-2.5 py-1 transition-all cursor-pointer ${
                    aiPreview.mode === 'proposed'
                      ? 'bg-neutral-950 text-white shadow-xs'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  Proposed
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" onClick={rejectAiPreview}>
                  <X className="h-3.5 w-3.5" />
                  Reject
                </Button>
                <Button size="sm" onClick={acceptAiPreview}>
                  <Check className="h-3.5 w-3.5" />
                  Accept Changes
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Single Unified Floating Right Panel */}
        {drawerOpen && (
          <div className="fixed inset-y-3 right-3 z-40 flex w-[calc(100vw-1.5rem)] max-w-[380px] shrink-0 flex-col overflow-hidden rounded-2xl border border-white bg-white/90 backdrop-blur-2xl ring-1 ring-neutral-950/[0.06] shadow-[0_12px_40px_rgba(0,0,0,0.12),inset_0_1px_0_0_rgba(255,255,255,0.9)] lg:static lg:my-3 lg:mr-3 lg:w-[380px] lg:bg-white/85">
            {/* Segmented Pill Switcher */}
            <div className="mx-3 mt-3 grid shrink-0 grid-cols-3 gap-1 rounded-xl bg-neutral-950/[0.05] p-1">
              <button
                type="button"
                onClick={() => setRightTab('inspector')}
                className={`rounded-lg py-1.5 text-xs font-medium transition-all cursor-pointer ${
                  rightTab === 'inspector'
                    ? 'bg-neutral-950 text-white shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                Inspect
              </button>
              <button
                type="button"
                onClick={() => setRightTab('trigger')}
                className={`rounded-lg py-1.5 text-xs font-medium transition-all cursor-pointer ${
                  rightTab === 'trigger'
                    ? 'bg-neutral-950 text-white shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                Trigger
              </button>
              <button
                type="button"
                onClick={() => setRightTab('ai')}
                className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium transition-all cursor-pointer ${
                  rightTab === 'ai'
                    ? 'bg-neutral-950 text-white shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                <Sparkles className="h-3 w-3" />
                AI
              </button>
            </div>

            {rightTab === 'inspector' && (
              <div className="flex-1 overflow-y-auto">
                <NodeInspector
                  taskTypes={taskTypesRes?.data ?? []}
                  users={usersRes?.data ?? []}
                />
              </div>
            )}

            {rightTab === 'trigger' && (
              <div className="flex-1 overflow-y-auto divide-y divide-neutral-950/[0.06]">
                <div className="p-4 space-y-3">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                    Webhook Trigger & Secret
                  </h3>
                  {wf && (
                    <div className="space-y-3 text-xs">
                      <div className="flex items-start justify-between gap-2 rounded-xl border border-neutral-950/[0.06] bg-neutral-950/[0.03] p-2.5">
                        <p className="break-all font-mono text-[11px] text-neutral-700">
                          POST {API_BASE_URL}/api/v1/webhooks/{wf.webhookToken}
                        </p>
                        <button
                          type="button"
                          title="Copy Webhook URL"
                          onClick={() => {
                            navigator.clipboard.writeText(`${API_BASE_URL}/api/v1/webhooks/${wf.webhookToken}`);
                            setCopiedField('url');
                            setTimeout(() => setCopiedField(null), 1500);
                          }}
                          className="shrink-0 rounded-lg p-1 text-neutral-500 hover:bg-neutral-950/[0.06] hover:text-neutral-900 cursor-pointer"
                        >
                          {copiedField === 'url' ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>

                      <div className="rounded-xl border border-neutral-950/[0.06] bg-neutral-950/[0.03] p-3 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-medium text-neutral-700">
                            Signing Secret
                          </span>
                          <code className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] text-neutral-500 ring-1 ring-neutral-950/[0.06]">
                            •••• •••• ••••
                          </code>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setShowSecretModal(true)}
                            title="View full webhook signing secret"
                          >
                            <Eye className="h-3 w-3" />
                            View
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              navigator.clipboard.writeText(wf.webhookSigningSecret);
                              setCopiedField('secret');
                              setTimeout(() => setCopiedField(null), 1500);
                            }}
                            title="Copy webhook signing secret"
                          >
                            {copiedField === 'secret' ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedField === 'secret' ? 'Copied' : 'Copy'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setConfirmAction({ type: 'rotate_secret' })}
                            title="Rotate signing secret"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Rotate
                          </Button>
                        </div>
                      </div>

                      <div>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <label className="text-[11px] font-medium text-neutral-600">
                            Test Payload (JSON)
                          </label>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => generateTestPayload('pass')}
                              title="Generate payload that satisfies condition rules (TRUE)"
                              className="rounded-lg border border-neutral-200/80 bg-white/80 px-2 py-0.5 text-[10px] font-medium text-neutral-700 hover:bg-neutral-950 hover:text-white hover:border-neutral-950 cursor-pointer transition-colors"
                            >
                              Auto: Pass
                            </button>
                            <button
                              type="button"
                              onClick={() => generateTestPayload('fail')}
                              title="Generate payload that fails condition rules (FALSE)"
                              className="rounded-lg border border-neutral-200/80 bg-white/80 px-2 py-0.5 text-[10px] font-medium text-neutral-700 hover:bg-neutral-950 hover:text-white hover:border-neutral-950 cursor-pointer transition-colors"
                            >
                              Auto: Fail
                            </button>
                          </div>
                        </div>
                        <textarea
                          rows={8}
                          className="min-h-[160px] w-full resize-y rounded-xl border border-neutral-200/80 bg-white/80 p-3 font-mono text-xs leading-relaxed text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
                          value={testPayload}
                          onChange={(e) => setTestPayload(e.target.value)}
                        />
                      </div>

                      <div className="flex gap-2">
                        <Button size="sm" className="flex-1" onClick={handleTestTrigger}>
                          <Play className="h-3.5 w-3.5" />
                          Test Sync Trigger
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            try {
                              const parsed = JSON.parse(testPayload);
                              const bodyStr = JSON.stringify(parsed);
                              const sig = await signPayloadHmac(bodyStr, wf.webhookSigningSecret);
                              const curlCmd = [
                                `curl -X POST "${API_BASE_URL}/api/v1/webhooks/${wf.webhookToken}?mode=sync"`,
                                `  -H "Content-Type: application/json"`,
                                `  -H "X-Webhook-Signature: ${sig}"`,
                                `  -H "Idempotency-Key: demo-${Date.now()}"`,
                                `  -d '${bodyStr.replace(/'/g, "'\\''")}'`,
                              ].join(' \\\n');
                              await navigator.clipboard.writeText(curlCmd);
                              showToast('success', 'Signed cURL command copied to clipboard.');
                            } catch {
                              showToast('error', 'Fix invalid JSON payload before copying cURL.');
                            }
                          }}
                          title="Copy signed cURL command"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          cURL
                        </Button>
                      </div>

                      {lastTestResult && (
                        <div
                          className={`rounded-xl border p-3 text-xs space-y-2 ${
                            lastTestResult.ok
                              ? 'border-emerald-200/80 bg-emerald-50/70'
                              : 'border-rose-200/80 bg-rose-50/70'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Badge
                              variant={
                                !lastTestResult.ok
                                  ? 'danger'
                                  : lastTestResult.status === 'COMPLETED'
                                    ? 'success'
                                    : lastTestResult.status === 'WAITING_FOR_TASK'
                                      ? 'warning'
                                      : 'default'
                              }
                            >
                              {lastTestResult.status}
                            </Badge>
                            <span className="text-[10px] text-neutral-500">
                              {lastTestResult.timestamp}
                            </span>
                          </div>
                          {lastTestResult.message && (
                            <p className="text-[11px] text-rose-700 break-words">
                              {lastTestResult.message}
                            </p>
                          )}
                          {lastTestResult.runId && (
                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              <code className="truncate font-mono text-[10px] text-neutral-600">
                                {lastTestResult.runId}
                              </code>
                              <Link
                                href={`/dashboard/runs/${lastTestResult.runId}`}
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-neutral-950 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-neutral-800 transition-colors"
                              >
                                Inspect Run
                                <ArrowUpRight className="h-3 w-3" />
                              </Link>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="p-4 space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                    Versions
                  </h3>
                  {(wfRes?.data?.versions ?? []).map((v) => (
                    <div key={v.id} className="flex items-center justify-between text-xs py-1">
                      <span className="flex items-center gap-2 font-medium text-neutral-800">
                        v{v.versionNumber}
                        {v.id === wf?.publishedVersionId && <Badge variant="success">Live</Badge>}
                      </span>
                      {v.isPublished && v.id !== wf?.publishedVersionId && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setConfirmAction({
                              type: 'rollback',
                              versionId: v.id,
                              versionNumber: v.versionNumber,
                            })
                          }
                        >
                          Rollback
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {rightTab === 'ai' && (
              <AiAssistantDrawer
                workflowId={workflowId}
                onClose={() => setDrawerOpen(false)}
                embedded
              />
            )}
          </div>
        )}

        <ConfirmDialog
          open={confirmAction !== null}
          title={
            confirmAction?.type === 'save_draft'
              ? 'Save workflow draft?'
              : confirmAction?.type === 'publish'
                ? 'Publish workflow version?'
                : confirmAction?.type === 'rotate_secret'
                  ? 'Rotate workflow signing secret?'
                  : `Roll back to v${confirmAction?.versionNumber ?? ''}?`
          }
          description={
            confirmAction?.type === 'save_draft'
              ? 'This will save your current canvas nodes, connections, and configurations to the draft.'
              : confirmAction?.type === 'publish'
                ? 'This will snapshot the current draft as an immutable live version for incoming webhook triggers.'
                : confirmAction?.type === 'rotate_secret'
                  ? 'Callers using the old workflow signing secret will fail X-Webhook-Signature verification until updated.'
                  : 'Incoming webhook triggers will immediately execute this previous published version.'
          }
          confirmLabel={
            confirmAction?.type === 'save_draft'
              ? 'Save Draft'
              : confirmAction?.type === 'publish'
                ? 'Publish'
                : confirmAction?.type === 'rotate_secret'
                  ? 'Rotate Secret'
                  : 'Rollback'
          }
          variant={confirmAction?.type === 'rotate_secret' ? 'danger' : 'default'}
          loading={
            saveMutation.isPending ||
            publishMutation.isPending ||
            rotateSecretMutation.isPending ||
            rollbackMutation.isPending
          }
          onCancel={() => setConfirmAction(null)}
          onConfirm={() => {
            if (!confirmAction) return;
            if (confirmAction.type === 'save_draft') {
              saveMutation.mutate(undefined, { onSettled: () => setConfirmAction(null) });
            } else if (confirmAction.type === 'publish') {
              publishMutation.mutate(undefined, { onSettled: () => setConfirmAction(null) });
            } else if (confirmAction.type === 'rotate_secret') {
              rotateSecretMutation.mutate(undefined, {
                onSettled: () => setConfirmAction(null),
              });
            } else {
              rollbackMutation.mutate(confirmAction.versionId, {
                onSettled: () => setConfirmAction(null),
              });
            }
          }}
        >
          {draftDiff && (
            <WorkflowDiffCard
              diff={draftDiff}
              title="Changes Since Last Saved Draft"
              emptyText="No changes from saved draft"
            />
          )}
        </ConfirmDialog>

        <ConfirmDialog
          open={pendingLeaveHref !== null}
          title="You have unsaved changes"
          description="Save your workflow draft before leaving, or discard your unsaved edits."
          confirmLabel="Save Draft & Leave"
          cancelLabel="Stay"
          variant="danger"
          loading={saveMutation.isPending}
          secondaryAction={{
            label: 'Leave Without Saving',
            variant: 'destructive',
            onClick: () => {
              const target = pendingLeaveHref;
              if (aiPreview) rejectAiPreview();
              markClean();
              setPendingLeaveHref(null);
              if (target) router.push(target);
            },
          }}
          onCancel={() => setPendingLeaveHref(null)}
          onConfirm={() => {
            const target = pendingLeaveHref;
            if (aiPreview) acceptAiPreview();
            saveMutation.mutate(undefined, {
              onSuccess: (res) => {
                if (res.success && target) {
                  setPendingLeaveHref(null);
                  router.push(target);
                }
              },
            });
          }}
        />

        {toast && (
          <div
            className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-2xl border px-4 py-3 text-xs font-medium backdrop-blur-2xl shadow-xl ${
              toast.type === 'success'
                ? 'border-emerald-200 bg-emerald-50/95 text-emerald-800'
                : 'border-rose-200 bg-rose-50/95 text-rose-800'
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="rounded-lg p-0.5 hover:bg-black/5 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {showSecretModal && wf && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/35 backdrop-blur-xs p-4">
            <div className="w-full max-w-md rounded-2xl border border-white bg-white/90 p-5 backdrop-blur-2xl ring-1 ring-neutral-950/[0.08] shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-neutral-950">
                  Workflow Webhook Signing Secret
                </h3>
                <button
                  type="button"
                  onClick={() => setShowSecretModal(false)}
                  className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-950/[0.05] hover:text-neutral-700 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-neutral-500">
                Use this per-workflow secret to compute the HMAC-SHA256{' '}
                <code className="font-mono text-neutral-800">X-Webhook-Signature</code> header when
                triggering this workflow.
              </p>
              <div className="rounded-xl border border-neutral-950/[0.06] bg-neutral-950/[0.03] p-3 font-mono text-xs text-neutral-950 break-all select-all">
                {wf.webhookSigningSecret}
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(wf.webhookSigningSecret);
                    setCopiedField('secret');
                    setTimeout(() => setCopiedField(null), 1500);
                  }}
                >
                  {copiedField === 'secret' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedField === 'secret' ? 'Copied' : 'Copy Secret'}
                </Button>
                <Button size="sm" onClick={() => setShowSecretModal(false)}>
                  Done
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
