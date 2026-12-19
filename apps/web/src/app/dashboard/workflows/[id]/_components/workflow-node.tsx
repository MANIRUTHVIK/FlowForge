'use client';

import { Handle, Position, type NodeProps } from '@xyflow/react';
import { CheckSquare, GitFork, Globe, Zap } from 'lucide-react';
import type {
  ConditionConfig,
  OutboundWebhookConfig,
  TaskNodeConfig,
} from '@flowforge/contracts';
import type { FlowNodeData } from '@/store/workflow-editor-store';

function getConfigPreview(data: FlowNodeData): string {
  if (data.nodeType === 'trigger') {
    return 'POST /webhooks/…';
  }
  if (data.nodeType === 'condition') {
    const c = data.config as ConditionConfig | undefined;
    const rule = c?.rules?.[0];
    if (rule?.left) {
      const right = rule.operator === 'is_empty' ? '' : ` ${rule.right ?? ''}`;
      return `${rule.left} ${rule.operator}${right}`;
    }
    return 'Configure condition rule';
  }
  if (data.nodeType === 'outbound_webhook') {
    const w = data.config as OutboundWebhookConfig | undefined;
    if (w?.url) {
      return `${w.method ?? 'POST'} ${w.url}`;
    }
    return `${w?.method ?? 'POST'} Configure endpoint`;
  }
  const t = data.config as TaskNodeConfig | undefined;
  return `${t?.title || 'Human task'} · ${t?.assigneeMode ?? 'static'}`;
}

export function WorkflowCanvasNode({ data, selected }: NodeProps & { data: FlowNodeData }) {
  const styles: Record<
    FlowNodeData['nodeType'],
    { chip: string; icon: typeof Zap; typeLabel: string }
  > = {
    trigger: {
      chip: 'bg-neutral-950 text-white shadow-xs',
      icon: Zap,
      typeLabel: 'Trigger',
    },
    condition: {
      chip: 'bg-amber-500/12 text-amber-700 ring-1 ring-amber-500/20',
      icon: GitFork,
      typeLabel: 'Condition',
    },
    outbound_webhook: {
      chip: 'bg-neutral-950/[0.06] text-neutral-800 ring-1 ring-neutral-950/10',
      icon: Globe,
      typeLabel: 'Webhook',
    },
    task: {
      chip: 'bg-emerald-500/12 text-emerald-700 ring-1 ring-emerald-500/20',
      icon: CheckSquare,
      typeLabel: 'Human Task',
    },
  };

  const meta = styles[data.nodeType];
  const Icon = meta.icon;
  const preview = getConfigPreview(data);
  const diffStatus = data.diffStatus;

  const containerStyle =
    diffStatus === 'added'
      ? 'border-dashed border-emerald-400 bg-emerald-50/80 ring-1 ring-emerald-500/25 shadow-[0_10px_28px_rgba(16,185,129,0.12)]'
      : diffStatus === 'modified'
        ? 'border-amber-400 bg-amber-50/55 ring-2 ring-amber-400/30 shadow-[0_10px_28px_rgba(245,158,11,0.12)]'
        : diffStatus === 'removed'
          ? 'opacity-50 border-dashed border-rose-300 bg-rose-50/60 ring-1 ring-rose-400/20'
          : selected
            ? 'border-white bg-white/90 ring-2 ring-neutral-950 shadow-[0_14px_34px_rgba(0,0,0,0.10),inset_0_1px_0_0_rgba(255,255,255,0.95)]'
            : 'border-white bg-white/90 ring-1 ring-neutral-950/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.05),inset_0_1px_0_0_rgba(255,255,255,0.95)] hover:ring-neutral-950/15';

  return (
    <div
      className={`relative min-w-[236px] max-w-[260px] rounded-2xl border px-3.5 py-3 backdrop-blur-xl transition-all ${containerStyle}`}
    >
      {diffStatus && (
        <span
          className={`absolute -top-2.5 right-3 rounded-full px-2 py-0.5 text-[10px] font-semibold shadow-xs ring-1 ${
            diffStatus === 'added'
              ? 'bg-emerald-600 text-white ring-emerald-500'
              : diffStatus === 'modified'
                ? 'bg-amber-500 text-white ring-amber-400'
                : 'bg-rose-600 text-white ring-rose-500'
          }`}
        >
          {diffStatus === 'added' ? '+ New' : diffStatus === 'modified' ? '~ Modified' : '− Removed'}
        </span>
      )}
      {data.nodeType !== 'trigger' && (
        <Handle
          type="target"
          position={Position.Top}
          className="!h-2.5 !w-2.5 !border-2 !border-white !bg-neutral-950 !shadow-xs"
        />
      )}

      <div className="flex items-center gap-2.5">
        <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${meta.chip}`}>
          <Icon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-medium uppercase tracking-wider text-neutral-400">
            {meta.typeLabel}
          </p>
          {data.previousLabel ? (
            <div className="space-y-0.5">
              <p className="truncate text-[11px] text-rose-600 line-through">{data.previousLabel}</p>
              <p className="truncate text-[13px] font-semibold text-neutral-950">{data.label}</p>
            </div>
          ) : (
            <p className="truncate text-[13px] font-semibold text-neutral-950">{data.label}</p>
          )}
        </div>
      </div>

      {diffStatus === 'modified' && data.previousSummary && data.previousSummary !== preview ? (
        <div className="mt-2.5 space-y-1 rounded-lg border border-amber-200/80 bg-white/80 p-2 font-mono text-[10px]">
          <p className="truncate text-rose-700 line-through">− {data.previousSummary}</p>
          <p className="truncate text-emerald-700 font-medium">+ {preview}</p>
        </div>
      ) : (
        <div className="mt-2.5 truncate rounded-lg border border-neutral-950/[0.05] bg-neutral-950/[0.03] px-2.5 py-1.5 font-mono text-[11px] text-neutral-600">
          {preview}
        </div>
      )}

      {data.nodeType === 'trigger' && (
        <>
          <Handle
            type="source"
            position={Position.Bottom}
            id="default"
            className="!h-2.5 !w-2.5 !border-2 !border-white !bg-neutral-950 !shadow-xs"
          />
          <div className="mt-2.5 flex justify-center border-t border-neutral-950/[0.06] pt-2">
            <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-700 ring-1 ring-neutral-200">
              On Event
            </span>
          </div>
        </>
      )}

      {data.nodeType === 'condition' && (
        <>
          <Handle
            type="source"
            position={Position.Bottom}
            id="true"
            style={{ left: '28%' }}
            className="!h-2.5 !w-2.5 !border-2 !border-white !bg-emerald-500 !shadow-xs"
          />
          <Handle
            type="source"
            position={Position.Bottom}
            id="false"
            style={{ left: '72%' }}
            className="!h-2.5 !w-2.5 !border-2 !border-white !bg-rose-500 !shadow-xs"
          />
          <div className="mt-2.5 flex items-center justify-between border-t border-neutral-950/[0.06] px-2 pt-2">
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200/80">
              True
            </span>
            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700 ring-1 ring-rose-200/80">
              False
            </span>
          </div>
        </>
      )}

      {data.nodeType === 'outbound_webhook' && (
        <>
          <Handle
            type="source"
            position={Position.Bottom}
            id="default"
            style={{ left: '30%' }}
            className="!h-2.5 !w-2.5 !border-2 !border-white !bg-neutral-950 !shadow-xs"
          />
          <Handle
            type="source"
            position={Position.Bottom}
            id="failure"
            style={{ left: '70%' }}
            className="!h-2.5 !w-2.5 !border-2 !border-white !bg-rose-500 !shadow-xs"
          />
          <div className="mt-2.5 flex items-center justify-between border-t border-neutral-950/[0.06] px-2 pt-2">
            <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-700 ring-1 ring-neutral-200">
              Next
            </span>
            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700 ring-1 ring-rose-200/80">
              Fail
            </span>
          </div>
        </>
      )}

      {data.nodeType === 'task' && (
        <>
          <Handle
            type="source"
            position={Position.Bottom}
            id="success"
            style={{ left: '30%' }}
            className="!h-2.5 !w-2.5 !border-2 !border-white !bg-emerald-500 !shadow-xs"
          />
          <Handle
            type="source"
            position={Position.Bottom}
            id="failure"
            style={{ left: '70%' }}
            className="!h-2.5 !w-2.5 !border-2 !border-white !bg-rose-500 !shadow-xs"
          />
          <div className="mt-2.5 flex items-center justify-between border-t border-neutral-950/[0.06] px-2 pt-2">
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200/80">
              Complete
            </span>
            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700 ring-1 ring-rose-200/80">
              Reject
            </span>
          </div>
        </>
      )}
    </div>
  );
}
