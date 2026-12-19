'use client';

import { useEffect, useRef, useState } from 'react';
import { Sparkles, Send, Check, X, Plus } from 'lucide-react';
import type { WorkflowGraph } from '@flowforge/contracts';
import { Button } from '@/components/ui/button';
import { API_BASE_URL, apiRequest, getAuthToken } from '@/lib/api-client';
import { useWorkflowEditorStore } from '@/store/workflow-editor-store';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  questions?: string[];
  graph?: WorkflowGraph;
  baselineGraph?: WorkflowGraph;
  isError?: boolean;
  decision?: 'accepted' | 'rejected';
}

function summarizeNodeConfig(node: WorkflowGraph['nodes'][number]): string {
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

function isSameGraphStructure(a: WorkflowGraph, b: WorkflowGraph): boolean {
  if (a.nodes.length !== b.nodes.length || a.edges.length !== b.edges.length) return false;
  const aNodes = new Map(a.nodes.map((n) => [n.id, `${n.type}:${n.label}`]));
  for (const n of b.nodes) {
    if (aNodes.get(n.id) !== `${n.type}:${n.label}`) return false;
  }
  const edgeKey = (e: WorkflowGraph['edges'][number]) =>
    `${e.source}:${e.sourceHandle ?? 'default'}->${e.target}`;
  const aEdges = new Set(a.edges.map(edgeKey));
  return b.edges.every((e) => aEdges.has(edgeKey(e)));
}

function computeGraphDiff(current: WorkflowGraph, proposed: WorkflowGraph) {
  const currentNodes = new Map(current.nodes.map((n) => [n.id, n]));
  const proposedNodes = new Map(proposed.nodes.map((n) => [n.id, n]));
  const labelFor = (id: string) =>
    proposedNodes.get(id)?.label ?? currentNodes.get(id)?.label ?? id;

  const added = proposed.nodes.filter((n) => !currentNodes.has(n.id));
  const removed = current.nodes.filter((n) => !proposedNodes.has(n.id));
  const modified = proposed.nodes.filter((n) => {
    const prev = currentNodes.get(n.id);
    return prev && JSON.stringify(prev) !== JSON.stringify(n);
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

  return { added, removed, modified, addedEdges, removedEdges };
}

const WELCOME_MESSAGE: ChatMessage = {
  role: 'assistant',
  content:
    'Describe the automation you want in plain English. I will ask clarifying questions if anything is missing, and then generate a draft workflow for you to review.',
};

export function AiAssistantDrawer({
  workflowId,
  onClose,
  embedded = false,
}: {
  workflowId: string;
  onClose: () => void;
  embedded?: boolean;
}) {
  const { toWorkflowGraph, loadGraph } = useWorkflowEditorStore();
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [streamStatus, setStreamStatus] = useState<string>('Thinking...');
  const [streamBytes, setStreamBytes] = useState(0);
  const [snapshotBeforeAi, setSnapshotBeforeAi] = useState<WorkflowGraph | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  function handleAcceptDraft(msgIndex: number, proposed: WorkflowGraph) {
    setSnapshotBeforeAi((prev) => prev ?? toWorkflowGraph());
    loadGraph(proposed);
    setMessages((prev) =>
      prev.map((msg, i) => (i === msgIndex ? { ...msg, decision: 'accepted' } : msg)),
    );
  }

  function handleRejectDraft(msgIndex: number) {
    if (snapshotBeforeAi) {
      loadGraph(snapshotBeforeAi);
      setSnapshotBeforeAi(null);
    }
    setMessages((prev) =>
      prev.map((msg, i) => (i === msgIndex ? { ...msg, decision: 'rejected' } : msg)),
    );
  }

  useEffect(() => {
    let active = true;
    async function loadLatestConversation() {
      const listRes = await apiRequest<Array<{ id: string; workflowId: string | null }>>(
        '/api/v1/ai/conversations',
      );
      if (!active || !listRes.success || !listRes.data) return;
      const match = listRes.data.find((c) => c.workflowId === workflowId);
      if (!match) return;

      const detailRes = await apiRequest<{
        conversation: { id: string; draftGraphJson?: WorkflowGraph | null };
        messages: Array<{ role: 'user' | 'assistant'; content: string }>;
      }>(`/api/v1/ai/conversations/${match.id}`);
      if (!active || !detailRes.success || !detailRes.data) return;

      const currentCanvas = toWorkflowGraph();
      const draftGraph = detailRes.data.conversation.draftGraphJson;
      const alreadyApplied =
        Boolean(draftGraph) && isSameGraphStructure(draftGraph!, currentCanvas);

      setConversationId(detailRes.data.conversation.id);
      if (detailRes.data.messages.length > 0) {
        setMessages([
          WELCOME_MESSAGE,
          ...detailRes.data.messages.map((m, idx, arr) => ({
            role: m.role,
            content: m.content,
            ...(idx === arr.length - 1 && m.role === 'assistant' && draftGraph
              ? {
                  graph: draftGraph,
                  ...(alreadyApplied ? { decision: 'accepted' as const } : {}),
                }
              : {}),
          })),
        ]);
      }
    }
    void loadLatestConversation();
    return () => {
      active = false;
    };
  }, [workflowId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading, streamBytes]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || loading) return;

    const userText = input.trim();
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', content: userText }]);
    setLoading(true);
    setStreamStatus('Connecting...');
    setStreamBytes(0);

    try {
      const token = getAuthToken();
      const response = await fetch(`${API_BASE_URL}/api/v1/ai/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          conversationId,
          workflowId,
          message: userText,
          currentGraph: toWorkflowGraph(),
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`AI request failed (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const rawEvent of events) {
          const line = rawEvent.trim();
          if (!line.startsWith('data:')) continue;
          const payload = JSON.parse(line.slice(5).trim()) as
            | { type: 'status'; text: string }
            | { type: 'chunk'; delta: string }
            | {
                type: 'done';
                data: {
                  conversationId: string;
                  status: 'clarifying' | 'ready';
                  reply: string;
                  questions?: string[];
                  graph?: WorkflowGraph;
                };
              }
            | { type: 'error'; message: string };

          if (payload.type === 'status') {
            setStreamStatus(payload.text);
          } else if (payload.type === 'chunk') {
            setStreamBytes((n) => n + payload.delta.length);
          } else if (payload.type === 'done') {
            setConversationId(payload.data.conversationId);
            const baselineGraph = toWorkflowGraph();
            setMessages((prev) => [
              ...prev,
              {
                role: 'assistant',
                content: payload.data.reply,
                questions: payload.data.questions,
                graph: payload.data.graph,
                ...(payload.data.graph ? { baselineGraph } : {}),
              },
            ]);
          } else if (payload.type === 'error') {
            throw new Error(payload.message);
          }
        }
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content:
            err instanceof Error
              ? err.message
              : 'Unable to reach the AI assistant. Please try again.',
          isError: true,
        },
      ]);
    } finally {
      setLoading(false);
      setStreamBytes(0);
    }
  }

  return (
    <div
      className={
        embedded
          ? 'flex flex-1 min-h-0 flex-col overflow-hidden'
          : 'my-3 mr-3 flex w-96 shrink-0 flex-col overflow-hidden rounded-2xl border border-white bg-white/90 shadow-xl backdrop-blur-2xl ring-1 ring-neutral-950/[0.06]'
      }
    >
      <div className="flex items-center justify-between border-b border-neutral-950/[0.06] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-neutral-950" />
          <span className="text-xs font-semibold text-neutral-950">AI Workflow Assistant</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Start new conversation"
            onClick={() => {
              setConversationId(undefined);
              setMessages([WELCOME_MESSAGE]);
            }}
            className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-950/[0.05] hover:text-neutral-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          {!embedded && (
            <button onClick={onClose} className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-950/[0.05] hover:text-neutral-700 cursor-pointer">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`rounded-lg p-3 text-xs ${
              m.role === 'user'
                ? 'ml-6 bg-neutral-950 text-white'
                : m.isError
                  ? 'mr-4 border border-rose-200 bg-rose-50 text-rose-800'
                  : 'mr-4 bg-neutral-950/[0.04] text-neutral-800'
            }`}
          >
            <p className="whitespace-pre-wrap">{m.content}</p>
            {m.questions && m.questions.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-700">
                {m.questions.map((q, qIdx) => (
                  <li key={qIdx}>{q}</li>
                ))}
              </ul>
            )}
            {m.graph && (() => {
              const baseline = m.baselineGraph ?? toWorkflowGraph();
              const diff = computeGraphDiff(baseline, m.graph);
              const totalChanges =
                diff.added.length +
                diff.removed.length +
                diff.modified.length +
                diff.addedEdges.length +
                diff.removedEdges.length;

              return (
                <div className="mt-3 rounded-lg border border-slate-200 bg-white overflow-hidden shadow-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700">
                    <span>Workflow Diff</span>
                    <div className="flex items-center gap-1.5 font-mono text-[10px]">
                      {diff.added.length + diff.addedEdges.length > 0 && (
                        <span className="text-emerald-700">
                          +{diff.added.length + diff.addedEdges.length}
                        </span>
                      )}
                      {diff.removed.length + diff.removedEdges.length > 0 && (
                        <span className="text-rose-700">
                          −{diff.removed.length + diff.removedEdges.length}
                        </span>
                      )}
                      {diff.modified.length > 0 && (
                        <span className="text-amber-700">~{diff.modified.length}</span>
                      )}
                      {totalChanges === 0 && <span className="text-slate-400">No changes</span>}
                    </div>
                  </div>

                  <div className="max-h-56 overflow-y-auto p-2.5 space-y-1.5 font-mono text-[11px]">
                    {diff.added.map((n) => (
                      <div key={`add-${n.id}`} className="rounded bg-emerald-50 px-2 py-1 text-emerald-900 border-l-2 border-emerald-500">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <span>+</span>
                          <span className="truncate">{n.label}</span>
                          <span className="ml-auto text-[10px] font-normal opacity-75">{n.type}</span>
                        </div>
                        <p className="mt-0.5 truncate pl-3.5 text-[10px] text-emerald-700">
                          {summarizeNodeConfig(n)}
                        </p>
                      </div>
                    ))}
                    {diff.modified.map((n) => (
                      <div key={`mod-${n.id}`} className="rounded bg-amber-50 px-2 py-1 text-amber-900 border-l-2 border-amber-500">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <span>~</span>
                          <span className="truncate">{n.label}</span>
                          <span className="ml-auto text-[10px] font-normal opacity-75">{n.type}</span>
                        </div>
                        <p className="mt-0.5 truncate pl-3.5 text-[10px] text-amber-700">
                          {summarizeNodeConfig(n)}
                        </p>
                      </div>
                    ))}
                    {diff.removed.map((n) => (
                      <div key={`rem-${n.id}`} className="rounded bg-rose-50 px-2 py-1 text-rose-900 border-l-2 border-rose-500">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <span>−</span>
                          <span className="truncate">{n.label}</span>
                          <span className="ml-auto text-[10px] font-normal opacity-75">{n.type}</span>
                        </div>
                      </div>
                    ))}
                    {diff.addedEdges.map((e) => (
                      <div key={`e-add-${e.id}`} className="rounded bg-emerald-50/70 px-2 py-0.5 text-[10px] text-emerald-800 border-l-2 border-emerald-400">
                        + {e.text}
                      </div>
                    ))}
                    {diff.removedEdges.map((e) => (
                      <div key={`e-rem-${e.id}`} className="rounded bg-rose-50/70 px-2 py-0.5 text-[10px] text-rose-800 border-l-2 border-rose-400">
                        − {e.text}
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-slate-100 bg-slate-50 px-3 py-2">
                    {m.decision === 'accepted' ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-emerald-700">
                          {snapshotBeforeAi ? 'Applied to canvas (unsaved)' : 'Already applied on canvas'}
                        </span>
                        {snapshotBeforeAi && (
                          <Button size="sm" variant="outline" onClick={() => handleRejectDraft(idx)}>
                            <X className="h-3 w-3" />
                            Revert
                          </Button>
                        )}
                      </div>
                    ) : m.decision === 'rejected' ? (
                      <p className="text-[11px] font-medium text-slate-500">
                        Suggestion rejected
                      </p>
                    ) : totalChanges === 0 ? (
                      <span className="text-[11px] font-medium text-emerald-700">
                        Already applied on canvas
                      </span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Button size="sm" onClick={() => handleAcceptDraft(idx, m.graph!)}>
                          <Check className="h-3.5 w-3.5" />
                          Accept Changes
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => handleRejectDraft(idx)}>
                          <X className="h-3.5 w-3.5" />
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        ))}
        {loading && (
          <div className="mr-4 flex items-center gap-2.5 rounded-xl border border-neutral-950/10 bg-neutral-950/[0.04] p-3 text-xs text-neutral-800">
            <Sparkles className="h-4 w-4 shrink-0 animate-pulse text-neutral-950" />
            <div className="flex-1 space-y-1">
              <div className="flex items-center gap-1.5 font-medium">
                <span>{streamBytes > 0 ? 'Streaming workflow...' : streamStatus}</span>
                <span className="inline-flex gap-0.5">
                  <span className="h-1 w-1 animate-bounce rounded-full bg-neutral-950 [animation-delay:-0.2s]" />
                  <span className="h-1 w-1 animate-bounce rounded-full bg-neutral-950 [animation-delay:-0.1s]" />
                  <span className="h-1 w-1 animate-bounce rounded-full bg-neutral-950" />
                </span>
              </div>
              {streamBytes > 0 && (
                <p className="text-[10px] text-neutral-500">
                  Receiving response ({streamBytes} chars)
                </p>
              )}
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={handleSend} className="flex items-end gap-2 border-t border-neutral-950/[0.06] px-3 pt-3 pb-4">
        <textarea
          rows={3}
          placeholder="Describe your workflow... (Enter to send, Shift+Enter for new line)"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSend(e);
            }
          }}
          className="flex-1 resize-none overflow-y-auto rounded-xl border border-neutral-200/80 bg-white/80 px-3 py-2 text-xs text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
        />
        <Button type="submit" size="sm" disabled={loading} className="shrink-0">
          <Send className="h-3.5 w-3.5" />
        </Button>
      </form>
    </div>
  );
}
