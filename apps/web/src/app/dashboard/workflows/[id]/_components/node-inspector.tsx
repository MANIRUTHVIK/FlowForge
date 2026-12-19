'use client';

import { ChevronDown, MousePointerClick, Trash2 } from 'lucide-react';
import type {
  ConditionConfig,
  ConditionOperator,
  OutboundWebhookConfig,
  TaskNodeConfig,
} from '@flowforge/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { summarizeNodeConfig } from '@/lib/workflow-diff';
import { useWorkflowEditorStore } from '@/store/workflow-editor-store';

interface NodeInspectorProps {
  taskTypes: Array<{ id: string; name: string }>;
  users: Array<{ id: string; name: string; email: string }>;
}

const OPERATORS: ConditionOperator[] = [
  '==',
  '!=',
  '>',
  '>=',
  '<',
  '<=',
  'contains',
  'starts_with',
  'is_empty',
];

export function NodeInspector({ taskTypes, users }: NodeInspectorProps) {
  const { nodes, selectedNodeId, updateNodeData, deleteNode, aiPreview } = useWorkflowEditorStore();
  const node = nodes.find((n) => n.id === selectedNodeId);

  if (!node) {
    return (
      <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-neutral-950/10 bg-neutral-950/[0.02] p-6 text-center m-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-950/[0.05] text-neutral-500">
          <MousePointerClick className="h-4 w-4" />
        </div>
        <div className="space-y-1">
          <p className="text-xs font-semibold text-neutral-900">No node selected</p>
          <p className="text-[11px] leading-relaxed text-neutral-500">
            Click any node on the canvas to edit its rules, webhook payload, or assignee.
          </p>
        </div>
      </div>
    );
  }

  const { nodeType, label, config } = node.data;
  const baselineNode = aiPreview?.baseline.nodes.find((n) => n.id === node.id);
  const proposedNode = aiPreview?.proposed.nodes.find((n) => n.id === node.id);
  const isModifiedInPreview = node.data.diffStatus === 'modified' && baselineNode && proposedNode;

  return (
    <div className="space-y-4 p-4 text-xs">
      {isModifiedInPreview && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/75 p-3 space-y-1.5">
          <p className="text-[11px] font-semibold text-amber-900">AI Proposed Changes</p>
          {baselineNode.label !== proposedNode.label && (
            <div className="text-[11px] space-y-0.5">
              <span className="text-neutral-500">Label:</span>
              <p className="text-rose-700 line-through">− {baselineNode.label}</p>
              <p className="text-emerald-700 font-medium">+ {proposedNode.label}</p>
            </div>
          )}
          <div className="font-mono text-[10px] space-y-0.5">
            <p className="text-rose-700 line-through break-all">
              − {summarizeNodeConfig(baselineNode)}
            </p>
            <p className="text-emerald-700 font-medium break-all">
              + {summarizeNodeConfig(proposedNode)}
            </p>
          </div>
        </div>
      )}
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
          {nodeType.replace('_', ' ')} <span className="font-mono text-neutral-400">({node.id})</span>
        </span>
        {nodeType !== 'trigger' && (
          <Button size="sm" variant="destructive" onClick={() => deleteNode(node.id)}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      <div>
        <label className="mb-1 block font-medium text-neutral-700">Node Label</label>
        <Input
          value={label}
          onChange={(e) => updateNodeData(node.id, { label: e.target.value })}
        />
      </div>

      {nodeType === 'condition' && (() => {
        const c = config as ConditionConfig;
        const rule = c.rules[0] ?? { left: '', operator: '==' as ConditionOperator, right: '' };
        return (
          <div className="space-y-3">
            <div>
              <label className="mb-1 block font-medium text-neutral-700">Combinator</label>
              <div className="relative">
                <select
                  className="h-9 w-full appearance-none rounded-xl border border-neutral-200/80 bg-white/80 pl-3 pr-8 text-xs text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
                  value={c.combinator}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      config: { ...c, combinator: e.target.value as 'AND' | 'OR' },
                    })
                  }
                >
                  <option value="AND">AND (All rules match)</option>
                  <option value="OR">OR (Any rule matches)</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
              </div>
            </div>

            {c.rules.map((r, idx) => (
              <div key={idx} className="space-y-2 rounded-xl border border-neutral-950/[0.06] bg-neutral-950/[0.02] p-3">
                <Input
                  placeholder="Left ({{trigger.payload.amount}})"
                  value={r.left}
                  onChange={(e) => {
                    const rules = [...c.rules];
                    rules[idx] = { ...r, left: e.target.value };
                    updateNodeData(node.id, { config: { ...c, rules } });
                  }}
                />
                <div className="relative">
                  <select
                    className="h-8 w-full appearance-none rounded-xl border border-neutral-200/80 bg-white/80 pl-3 pr-8 text-xs text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
                    value={r.operator}
                    onChange={(e) => {
                      const rules = [...c.rules];
                      rules[idx] = { ...r, operator: e.target.value as ConditionOperator };
                      updateNodeData(node.id, { config: { ...c, rules } });
                    }}
                  >
                    {OPERATORS.map((op) => (
                      <option key={op} value={op}>
                        {op}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
                </div>
                {r.operator !== 'is_empty' && (
                  <Input
                    placeholder="Right value"
                    value={r.right !== undefined && r.right !== null ? String(r.right) : ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const num = Number(raw);
                      const parsed = raw !== '' && !Number.isNaN(num) ? num : raw;
                      const rules = [...c.rules];
                      rules[idx] = { ...r, right: parsed };
                      updateNodeData(node.id, { config: { ...c, rules } });
                    }}
                  />
                )}
              </div>
            ))}

            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                updateNodeData(node.id, {
                  config: { ...c, rules: [...c.rules, { ...rule }] },
                })
              }
            >
              + Add Rule
            </Button>
          </div>
        );
      })()}

      {nodeType === 'outbound_webhook' && (() => {
        const w = config as OutboundWebhookConfig;
        return (
          <div className="space-y-3">
            <div>
              <label className="mb-1 block font-medium text-neutral-700">HTTP Method</label>
              <div className="relative">
                <select
                  className="h-9 w-full appearance-none rounded-xl border border-neutral-200/80 bg-white/80 pl-3 pr-8 text-xs text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
                  value={w.method}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      config: { ...w, method: e.target.value as OutboundWebhookConfig['method'] },
                    })
                  }
                >
                  {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-medium text-neutral-700">URL</label>
              <Input
                value={w.url}
                onChange={(e) =>
                  updateNodeData(node.id, { config: { ...w, url: e.target.value } })
                }
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-neutral-700">JSON Body</label>
              <textarea
                rows={4}
                className="w-full rounded-xl border border-neutral-200/80 bg-white/80 p-2.5 font-mono text-xs text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
                value={typeof w.body === 'string' ? w.body : JSON.stringify(w.body ?? {}, null, 2)}
                onChange={(e) => {
                  try {
                    const parsed = JSON.parse(e.target.value);
                    updateNodeData(node.id, { config: { ...w, body: parsed } });
                  } catch {
                    updateNodeData(node.id, { config: { ...w, body: e.target.value } });
                  }
                }}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block font-medium text-neutral-700">Timeout (ms)</label>
                <Input
                  type="number"
                  value={w.timeoutMs}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      config: { ...w, timeoutMs: Number(e.target.value) || 5000 },
                    })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-neutral-700">Max Attempts</label>
                <Input
                  type="number"
                  value={w.retryPolicy.maxAttempts}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      config: {
                        ...w,
                        retryPolicy: {
                          ...w.retryPolicy,
                          maxAttempts: Number(e.target.value) || 1,
                        },
                      },
                    })
                  }
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-medium text-neutral-700">On Failure</label>
              <div className="relative">
                <select
                  className="h-9 w-full appearance-none rounded-xl border border-neutral-200/80 bg-white/80 pl-3 pr-8 text-xs text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
                  value={w.onFailure}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      config: { ...w, onFailure: e.target.value as 'halt' | 'route_failure' },
                    })
                  }
                >
                  <option value="halt">Halt Run with Error</option>
                  <option value="route_failure">Route to Failure Branch</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
              </div>
            </div>
          </div>
        );
      })()}

      {nodeType === 'task' && (() => {
        const t = config as TaskNodeConfig;
        return (
          <div className="space-y-3">
            <div>
              <label className="mb-1 block font-medium text-neutral-700">Task Title</label>
              <Input
                value={t.title}
                onChange={(e) =>
                  updateNodeData(node.id, { config: { ...t, title: e.target.value } })
                }
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-neutral-700">Task Type</label>
              <div className="relative">
                <select
                  className="h-9 w-full appearance-none rounded-xl border border-neutral-200/80 bg-white/80 pl-3 pr-8 text-xs text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
                  value={t.taskTypeId}
                  onChange={(e) =>
                    updateNodeData(node.id, { config: { ...t, taskTypeId: e.target.value } })
                  }
                >
                  {taskTypes.map((tt) => (
                    <option key={tt.id} value={tt.id}>
                      {tt.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-medium text-neutral-700">Assignee Mode</label>
              <div className="relative">
                <select
                  className="h-9 w-full appearance-none rounded-xl border border-neutral-200/80 bg-white/80 pl-3 pr-8 text-xs text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
                  value={t.assigneeMode}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      config: { ...t, assigneeMode: e.target.value as 'static' | 'dynamic' },
                    })
                  }
                >
                  <option value="static">Static Tenant User</option>
                  <option value="dynamic">Dynamic Template Variable</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
              </div>
            </div>
            {t.assigneeMode === 'static' ? (
              <div>
                <label className="mb-1 block font-medium text-neutral-700">Assignee</label>
                <div className="relative">
                  <select
                    className="h-9 w-full appearance-none rounded-xl border border-neutral-200/80 bg-white/80 pl-3 pr-8 text-xs text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
                    value={t.assigneeUserId ?? ''}
                    onChange={(e) =>
                      updateNodeData(node.id, { config: { ...t, assigneeUserId: e.target.value } })
                    }
                  >
                    <option value="">Select user...</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
                </div>
              </div>
            ) : (
              <div>
                <label className="mb-1 block font-medium text-neutral-700">Assignee Template</label>
                <Input
                  placeholder="{{trigger.payload.reviewerId}}"
                  value={t.assigneeTemplate ?? ''}
                  onChange={(e) =>
                    updateNodeData(node.id, {
                      config: { ...t, assigneeTemplate: e.target.value },
                    })
                  }
                />
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
