'use client';

import type { GraphDiffResult } from '@/lib/workflow-diff';
import { summarizeNodeConfig } from '@/lib/workflow-diff';

interface WorkflowDiffCardProps {
  diff: GraphDiffResult;
  title?: string;
  emptyText?: string;
}

export function WorkflowDiffCard({
  diff,
  title = 'Workflow Diff',
  emptyText = 'No changes',
}: WorkflowDiffCardProps) {
  return (
    <div className="rounded-xl border border-neutral-950/[0.08] bg-white/90 overflow-hidden shadow-xs">
      <div className="flex items-center justify-between border-b border-neutral-950/[0.06] bg-neutral-950/[0.03] px-3 py-1.5 text-[11px] font-semibold text-neutral-700">
        <span>{title}</span>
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
          {diff.totalChanges === 0 && <span className="text-neutral-400">{emptyText}</span>}
        </div>
      </div>

      {diff.totalChanges > 0 && (
        <div className="max-h-48 overflow-y-auto p-2.5 space-y-1.5 font-mono text-[11px]">
          {diff.added.map((n) => (
            <div
              key={`add-${n.id}`}
              className="rounded-lg bg-emerald-50/90 px-2.5 py-1.5 text-emerald-900 border-l-2 border-emerald-500"
            >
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
            <div
              key={`mod-${n.id}`}
              className="rounded-lg bg-amber-50/90 px-2.5 py-1.5 text-amber-900 border-l-2 border-amber-500"
            >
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
            <div
              key={`rem-${n.id}`}
              className="rounded-lg bg-rose-50/90 px-2.5 py-1.5 text-rose-900 border-l-2 border-rose-500"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <span>−</span>
                <span className="truncate">{n.label}</span>
                <span className="ml-auto text-[10px] font-normal opacity-75">{n.type}</span>
              </div>
            </div>
          ))}
          {diff.addedEdges.map((e) => (
            <div
              key={`e-add-${e.id}`}
              className="rounded-lg bg-emerald-50/60 px-2.5 py-1 text-[10px] text-emerald-800 border-l-2 border-emerald-400"
            >
              + {e.text}
            </div>
          ))}
          {diff.removedEdges.map((e) => (
            <div
              key={`e-rem-${e.id}`}
              className="rounded-lg bg-rose-50/60 px-2.5 py-1 text-[10px] text-rose-800 border-l-2 border-rose-400"
            >
              − {e.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
