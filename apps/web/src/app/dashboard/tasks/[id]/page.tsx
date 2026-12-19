'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, CheckCircle2, ChevronDown, ExternalLink, XCircle } from 'lucide-react';
import type { TaskFieldDefinition } from '@flowforge/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { apiRequest, getStoredUser } from '@/lib/api-client';

interface TaskDetailResponse {
  task: {
    id: string;
    workflowRunId: string;
    title: string;
    description: string | null;
    status: 'PENDING' | 'COMPLETED' | 'REJECTED';
    assigneeUserId: string;
    formDataJson: Record<string, unknown> | null;
    comment: string | null;
  };
  taskType: {
    id: string;
    name: string;
    fieldsJson: TaskFieldDefinition[];
  };
}

interface RunDetailResponse {
  run: {
    id: string;
    status: string;
    triggerPayload: Record<string, unknown>;
    outputJson: Record<string, unknown> | null;
    errorMessage: string | null;
    createdAt: string;
  };
  nodeRuns: Array<{
    id: string;
    nodeId: string;
    nodeType: string;
    status: string;
    inputJson: Record<string, unknown>;
    outputJson: Record<string, unknown>;
    attempt: number;
    errorMessage: string | null;
  }>;
}

export default function TaskDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const currentUser = getStoredUser();

  const [formData, setFormData] = useState<Record<string, unknown>>({});
  const [comment, setComment] = useState('');
  const [reassignUserId, setReassignUserId] = useState('');
  const [confirmAction, setConfirmAction] = useState<'complete' | 'reject' | 'reassign' | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showRawPayload, setShowRawPayload] = useState(true);
  const [expandedStepIds, setExpandedStepIds] = useState<Record<string, boolean>>({});
  const [stepIoTab, setStepIoTab] = useState<Record<string, 'input' | 'output'>>({});

  const { data: taskRes, isLoading } = useQuery({
    queryKey: ['task', id],
    queryFn: () => apiRequest<TaskDetailResponse>(`/api/v1/tasks/${id}`),
  });

  const workflowRunId = taskRes?.data?.task.workflowRunId;

  const { data: runRes } = useQuery({
    queryKey: ['run', workflowRunId],
    queryFn: () => apiRequest<RunDetailResponse>(`/api/v1/runs/${workflowRunId}`),
    enabled: Boolean(workflowRunId),
    refetchInterval: 4000,
  });

  const { data: usersRes } = useQuery({
    queryKey: ['tenant-users'],
    queryFn: () => apiRequest<Array<{ id: string; name: string; email: string; isActive: boolean }>>('/api/v1/tenant/users'),
  });

  useEffect(() => {
    const fields = taskRes?.data?.taskType?.fieldsJson;
    if (fields) {
      const defaults: Record<string, unknown> = {};
      for (const f of fields) {
        if (f.defaultValue !== undefined) defaults[f.name] = f.defaultValue;
      }
      setFormData(taskRes.data?.task.formDataJson ?? defaults);
    }
  }, [taskRes?.data?.task.id]);

  const actMutation = useMutation({
    mutationFn: (action: 'complete' | 'reject') =>
      apiRequest(`/api/v1/tasks/${id}/act`, {
        method: 'POST',
        body: JSON.stringify({ action, formData, comment: comment || undefined }),
      }),
    onSuccess: (res) => {
      if (res.success) {
        queryClient.invalidateQueries({ queryKey: ['task', id] });
        queryClient.invalidateQueries({ queryKey: ['tasks'] });
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
        router.push('/dashboard/runs');
      } else {
        setFeedback(res.message ?? res.error ?? 'Action failed');
      }
    },
  });

  const reassignMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/tasks/${id}/reassign`, {
        method: 'POST',
        body: JSON.stringify({ newAssigneeUserId: reassignUserId }),
      }),
    onSuccess: (res) => {
      setFeedback(res.message ?? res.error ?? 'Reassigned');
      queryClient.invalidateQueries({ queryKey: ['task', id] });
    },
  });

  async function handleFileUpload(fieldName: string, file: File) {
    const fd = new FormData();
    fd.append('file', file);
    const res = await apiRequest<{ url: string; originalName: string }>('/api/v1/tasks/upload', {
      method: 'POST',
      body: fd,
    });
    if (res.success && res.data) {
      setFormData((prev) => ({ ...prev, [fieldName]: res.data!.url }));
      setFeedback(`Uploaded ${res.data.originalName}`);
    }
  }

  if (isLoading || !taskRes?.data) {
    return <div className="p-8 text-sm text-neutral-500">Loading task...</div>;
  }

  const { task, taskType } = taskRes.data;
  const isPending = task.status === 'PENDING';
  const hasMissingRequired = taskType.fieldsJson.some((f) => {
    if (!f.required) return false;
    const v = formData[f.name];
    if (v === undefined || v === null) return true;
    if (typeof v === 'string') return v.trim() === '';
    if (Array.isArray(v)) return v.length === 0;
    if (typeof v === 'number') return Number.isNaN(v);
    return false;
  });
  const run = runRes?.data?.run;
  const nodeRuns = runRes?.data?.nodeRuns ?? [];

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8 space-y-5">
      {/* Top Breadcrumb Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/dashboard/tasks"
          className="inline-flex items-center gap-1.5 rounded-xl border border-white bg-white/80 px-3 py-1.5 text-xs font-medium text-neutral-700 backdrop-blur-xl ring-1 ring-neutral-950/[0.06] shadow-xs hover:text-neutral-950 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Inbox
        </Link>
        <code className="rounded-lg border border-neutral-950/[0.06] bg-white/70 px-2.5 py-1 font-mono text-[11px] text-neutral-500">
          Task {task.id}
        </code>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Task Form */}
        <div className="space-y-5 lg:col-span-5">
          <Card>
          <CardHeader className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-bold tracking-tight text-neutral-950">{task.title}</h1>
              <p className="mt-0.5 text-xs text-neutral-500">Task Type: {taskType.name}</p>
            </div>
            <Badge
              variant={
                task.status === 'COMPLETED'
                  ? 'success'
                  : task.status === 'REJECTED'
                    ? 'danger'
                    : 'warning'
              }
            >
              {task.status}
            </Badge>
          </CardHeader>

          <CardContent className="space-y-4">
            {task.description && <p className="text-sm text-neutral-600">{task.description}</p>}

          {taskType.fieldsJson.map((field) => {
            const val = formData[field.name];
            return (
              <div key={field.name} className="space-y-1.5">
                <label className="block text-xs font-semibold text-neutral-700">
                  {field.label} {field.required && <span className="text-rose-600">*</span>}
                </label>

                {field.type === 'text' && (
                  <Input
                    disabled={!isPending}
                    value={String(val ?? '')}
                    onChange={(e) => setFormData((p) => ({ ...p, [field.name]: e.target.value }))}
                  />
                )}

                {field.type === 'number' && (
                  <Input
                    type="number"
                    disabled={!isPending}
                    value={val !== undefined && val !== null ? String(val) : ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, [field.name]: Number(e.target.value) }))
                    }
                  />
                )}

                {field.type === 'date' && (
                  <DatePicker
                    disabled={!isPending}
                    value={String(val ?? '')}
                    onChange={(next) => setFormData((p) => ({ ...p, [field.name]: next }))}
                  />
                )}

                {field.type === 'single-select' && (
                  <Select
                    disabled={!isPending}
                    value={String(val ?? '')}
                    onChange={(e) => setFormData((p) => ({ ...p, [field.name]: e.target.value }))}
                  >
                    <option value="">Select...</option>
                    {(field.options ?? []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </Select>
                )}

                {field.type === 'multi-select' && (
                  <div className="flex flex-wrap gap-2">
                    {(field.options ?? []).map((opt) => {
                      const arr = Array.isArray(val) ? (val as string[]) : [];
                      const checked = arr.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={!isPending}
                          onClick={() => {
                            const next = checked ? arr.filter((x) => x !== opt) : [...arr, opt];
                            setFormData((p) => ({ ...p, [field.name]: next }));
                          }}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                            checked
                              ? 'border-neutral-950 bg-neutral-950 text-white'
                              : 'border-neutral-200/80 bg-white/70 text-neutral-700 hover:border-neutral-300'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                )}

                {field.type === 'file_upload' && (
                  <div className="rounded-xl border border-dashed border-neutral-950/15 bg-neutral-950/[0.02] p-3 space-y-1.5">
                    {isPending && (
                      <input
                        type="file"
                        className="text-xs text-neutral-600 file:mr-2 file:rounded-lg file:border-0 file:bg-neutral-950 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-white cursor-pointer"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleFileUpload(field.name, file);
                        }}
                      />
                    )}
                    {typeof val === 'string' && val && (
                      <p className="truncate text-xs text-neutral-900 underline decoration-neutral-300">{val}</p>
                    )}
                  </div>
                )}

                {field.type === 'user_picker' && (
                  <Select
                    disabled={!isPending}
                    value={String(val ?? '')}
                    onChange={(e) => setFormData((p) => ({ ...p, [field.name]: e.target.value }))}
                  >
                    <option value="">Select user...</option>
                    {(usersRes?.data ?? []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                  </Select>
                )}
              </div>
            );
          })}

          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700">Comment</label>
            <Input
              disabled={!isPending}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Optional decision notes"
            />
          </div>

          {feedback && (
            <div className="rounded-xl border border-neutral-950/[0.06] bg-neutral-950/[0.04] p-2.5 text-xs text-neutral-700">
              {feedback}
            </div>
          )}

          {isPending && (
            <div className="space-y-2.5 pt-2">
              {hasMissingRequired && (
                <div className="flex items-center gap-2 rounded-xl border border-neutral-950/[0.06] bg-neutral-950/[0.03] px-3 py-2 text-[11px] text-neutral-600">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-neutral-500" />
                  <span>
                    Fill all required (<span className="font-semibold text-neutral-900">*</span>) fields to complete or reject this task.
                  </span>
                </div>
              )}
              <div className="flex gap-2.5 border-t border-neutral-950/[0.06] pt-4">
                <Button
                  className="flex-1"
                  onClick={() => setConfirmAction('complete')}
                  disabled={actMutation.isPending || hasMissingRequired}
                >
                  Complete & Resume
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => setConfirmAction('reject')}
                  disabled={actMutation.isPending || hasMissingRequired}
                >
                  Reject
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {isPending && currentUser?.role === 'TENANT_ADMIN' && (
        <Card className="bg-white/70">
          <CardHeader>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              Admin Reassignment
            </h2>
          </CardHeader>
          <CardContent className="flex gap-2">
            <Select
              value={reassignUserId}
              onChange={(e) => setReassignUserId(e.target.value)}
            >
              <option value="">Select active user...</option>
              {(usersRes?.data ?? [])
                .filter((u) => u.isActive)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.email})
                  </option>
                ))}
            </Select>
            <Button
              variant="outline"
              disabled={!reassignUserId || reassignMutation.isPending}
              onClick={() => setConfirmAction('reassign')}
            >
              Reassign
            </Button>
          </CardContent>
        </Card>
      )}
        </div>

        {/* Right: Live Workflow Run Details */}
        <div className="space-y-4 lg:col-span-7">
          <Card className="flex max-h-[calc(100vh-6rem)] flex-col">
            <CardHeader className="flex shrink-0 flex-row items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold tracking-tight text-neutral-950">Workflow Run Details</h2>
                {run && (
                  <p className="font-mono text-[11px] text-neutral-500 mt-0.5">{run.id}</p>
                )}
              </div>
              {run && (
                <div className="flex items-center gap-2">
                  <Badge
                    variant={
                      run.status === 'COMPLETED'
                        ? 'success'
                        : run.status === 'FAILED'
                          ? 'danger'
                          : run.status === 'WAITING_FOR_TASK'
                            ? 'warning'
                            : 'default'
                    }
                  >
                    {run.status}
                  </Badge>
                  <Link
                    href={`/dashboard/runs/${task.workflowRunId}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-neutral-950 hover:underline"
                  >
                    Full View
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>
              )}
            </CardHeader>
            <CardContent className="flex-1 overflow-y-auto space-y-4">
              {!run ? (
                <p className="text-xs text-neutral-500">Loading workflow run...</p>
              ) : (
                <>
                  {(() => {
                    const conditionRuns = nodeRuns.filter((nr) => nr.nodeType === 'condition');
                    const failedRuns = nodeRuns.filter((nr) => nr.status === 'FAILED' || nr.errorMessage);
                    const payloadObj = (run.triggerPayload ?? {}) as Record<string, unknown>;

                    const resolvePayloadPath = (expr: unknown): { key: string; exists: boolean; val: unknown } | null => {
                      if (typeof expr !== 'string') return null;
                      const match = expr.match(/\{\{\s*trigger\.payload\.([a-zA-Z0-9_.]+)\s*\}\}/);
                      if (!match) return null;
                      const key = match[1];
                      const parts = key.split('.');
                      let cur: unknown = payloadObj;
                      for (const p of parts) {
                        if (cur && typeof cur === 'object' && p in (cur as Record<string, unknown>)) {
                          cur = (cur as Record<string, unknown>)[p];
                        } else {
                          return { key, exists: false, val: undefined };
                        }
                      }
                      return { key, exists: cur !== undefined && cur !== null && cur !== '', val: cur };
                    };

                    return (
                      <div className="rounded-xl border border-neutral-950/[0.06] bg-neutral-950/[0.03] p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                            Routing Context
                          </p>
                          {conditionRuns.length > 0 && (
                            <Badge
                              variant={
                                Boolean((conditionRuns[conditionRuns.length - 1].outputJson as { result?: boolean } | undefined)?.result)
                                  ? 'success'
                                  : 'danger'
                              }
                            >
                              Condition{' '}
                              {Boolean((conditionRuns[conditionRuns.length - 1].outputJson as { result?: boolean } | undefined)?.result)
                                ? 'TRUE'
                                : 'FALSE'}
                            </Badge>
                          )}
                        </div>
                        {conditionRuns.length === 0 && failedRuns.length === 0 && (
                          <p className="text-xs text-neutral-600">
                            Routed directly from the inbound webhook trigger.
                          </p>
                        )}
                        {conditionRuns.map((cr) => {
                          const input = cr.inputJson as {
                            combinator?: string;
                            rules?: Array<{ left?: string; operator?: string; right?: unknown }>;
                          };
                          const rules = input?.rules ?? [];
                          return (
                            <div key={cr.id} className="space-y-1.5">
                              {rules.map((r, rIdx) => {
                                const resolved = resolvePayloadPath(r.left);
                                const fieldLabel = resolved?.key ?? String(r.left ?? '');
                                const expected = `${r.operator ?? ''} ${r.right !== undefined && r.right !== '' ? String(r.right) : '""'}`.trim();

                                let rulePassed: boolean | null = null;
                                if (resolved) {
                                  if (!resolved.exists && r.operator !== 'is_empty') {
                                    rulePassed = false;
                                  } else if (r.operator === 'is_empty') {
                                    rulePassed = !resolved.exists;
                                  } else if (r.operator === 'contains') {
                                    rulePassed = String(resolved.val).includes(String(r.right ?? ''));
                                  } else if (r.operator === 'starts_with') {
                                    rulePassed = String(resolved.val).startsWith(String(r.right ?? ''));
                                  } else if (r.operator === '!=') {
                                    rulePassed = String(resolved.val) !== String(r.right ?? '');
                                  } else if (r.operator === '==') {
                                    rulePassed = String(resolved.val) === String(r.right ?? '');
                                  } else if (r.operator === '>') {
                                    rulePassed = Number(resolved.val) > Number(r.right);
                                  } else if (r.operator === '>=') {
                                    rulePassed = Number(resolved.val) >= Number(r.right);
                                  } else if (r.operator === '<') {
                                    rulePassed = Number(resolved.val) < Number(r.right);
                                  } else if (r.operator === '<=') {
                                    rulePassed = Number(resolved.val) <= Number(r.right);
                                  }
                                }

                                return (
                                  <div
                                    key={rIdx}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-950/[0.05] bg-white/85 px-2.5 py-1.5 text-xs"
                                  >
                                    <div className="flex items-center gap-2 font-mono text-[11px] text-neutral-800">
                                      {rulePassed === true && (
                                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-neutral-500" />
                                      )}
                                      {rulePassed === false && (
                                        <XCircle className="h-3.5 w-3.5 shrink-0 text-neutral-950" />
                                      )}
                                      <span className="font-semibold text-neutral-950">{fieldLabel}</span>
                                      <span className="text-neutral-500">{expected}</span>
                                    </div>
                                    {resolved && (
                                      !resolved.exists ? (
                                        <span className="rounded-md bg-neutral-950/[0.06] px-2 py-0.5 text-[11px] font-medium text-neutral-700">
                                          Missing
                                        </span>
                                      ) : (
                                        <span className="max-w-[160px] truncate rounded-md bg-neutral-950/[0.05] px-2 py-0.5 font-mono text-[11px] text-neutral-700">
                                          {String(resolved.val)}
                                        </span>
                                      )
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })}
                        {failedRuns.map((fr) => (
                          <div
                            key={fr.id}
                            className="rounded-lg border border-rose-200/80 bg-rose-50/70 px-2.5 py-2 text-xs text-rose-800"
                          >
                            Step <code className="font-mono font-semibold">{fr.nodeId}</code> ({fr.nodeType}) failed:{' '}
                            <span>{fr.errorMessage ?? 'Routed to failure branch'}</span>
                          </div>
                        ))}
                      </div>
                    );
                  })()}

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                        Trigger Input Payload
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowRawPayload((s) => !s)}
                        className="rounded-lg px-2 py-0.5 text-[11px] font-medium text-neutral-600 hover:bg-neutral-950/[0.05] hover:text-neutral-950 cursor-pointer transition-colors"
                      >
                        {showRawPayload ? 'Key-Value View' : 'Raw JSON'}
                      </button>
                    </div>
                    {showRawPayload ? (
                      <pre className="overflow-x-auto rounded-xl border border-neutral-950/[0.06] bg-neutral-950/[0.03] p-3 font-mono text-xs text-neutral-800">
                        {JSON.stringify(run.triggerPayload ?? {}, null, 2)}
                      </pre>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {Object.entries(run.triggerPayload ?? {}).map(([k, v]) => (
                          <div
                            key={k}
                            className="rounded-xl border border-neutral-950/[0.05] bg-white/80 px-3 py-2"
                          >
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                              {k}
                            </p>
                            <p className="mt-0.5 truncate font-mono text-xs text-neutral-900">
                              {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                            </p>
                          </div>
                        ))}
                        {Object.keys(run.triggerPayload ?? {}).length === 0 && (
                          <p className="text-xs text-neutral-500">Empty payload</p>
                        )}
                      </div>
                    )}
                  </div>

                  {run.errorMessage && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                      {run.errorMessage}
                    </div>
                  )}

                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Step-by-Step Node Executions
                    </p>
                    {nodeRuns.map((nr) => {
                      const isExpanded =
                        expandedStepIds[nr.id] ?? (nr.status === 'FAILED' || Boolean(nr.errorMessage));
                      const activeTab = stepIoTab[nr.id] ?? 'output';
                      return (
                        <div
                          key={nr.id}
                          className="rounded-xl border border-neutral-950/[0.06] bg-white/75 overflow-hidden transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedStepIds((prev) => ({ ...prev, [nr.id]: !isExpanded }))
                            }
                            className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-neutral-950/[0.03] cursor-pointer"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <code className="truncate font-mono text-xs font-semibold text-neutral-900">
                                {nr.nodeId}
                              </code>
                              <Badge variant="outline">{nr.nodeType}</Badge>
                              <Badge
                                variant={
                                  nr.status === 'COMPLETED'
                                    ? 'success'
                                    : nr.status === 'FAILED'
                                      ? 'danger'
                                      : 'warning'
                                }
                              >
                                {nr.status}
                              </Badge>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[11px] text-neutral-400">
                                Attempt #{nr.attempt}
                              </span>
                              <ChevronDown
                                className={`h-3.5 w-3.5 text-neutral-400 transition-transform ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                              />
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="border-t border-neutral-950/[0.06] bg-neutral-950/[0.02] p-3 space-y-2.5">
                              {nr.errorMessage && (
                                <p className="text-xs text-rose-600">{nr.errorMessage}</p>
                              )}
                              <div className="inline-flex rounded-lg bg-neutral-950/[0.05] p-0.5 text-[11px] font-medium">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStepIoTab((prev) => ({ ...prev, [nr.id]: 'output' }))
                                  }
                                  className={`rounded-md px-2.5 py-1 transition-all cursor-pointer ${
                                    activeTab === 'output'
                                      ? 'bg-neutral-950 text-white shadow-xs'
                                      : 'text-neutral-600 hover:text-neutral-950'
                                  }`}
                                >
                                  Output
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStepIoTab((prev) => ({ ...prev, [nr.id]: 'input' }))
                                  }
                                  className={`rounded-md px-2.5 py-1 transition-all cursor-pointer ${
                                    activeTab === 'input'
                                      ? 'bg-neutral-950 text-white shadow-xs'
                                      : 'text-neutral-600 hover:text-neutral-950'
                                  }`}
                                >
                                  Input
                                </button>
                              </div>
                              <pre className="max-h-56 overflow-auto rounded-xl border border-neutral-950/[0.06] bg-white/90 p-3 font-mono text-[11px] text-neutral-800">
                                {JSON.stringify(
                                  activeTab === 'input' ? nr.inputJson : nr.outputJson,
                                  null,
                                  2,
                                )}
                              </pre>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction === 'complete'
            ? 'Complete task and resume workflow?'
            : confirmAction === 'reject'
              ? 'Reject task and route to failure branch?'
              : 'Reassign task to selected user?'
        }
        description={
          confirmAction === 'complete'
            ? 'This will submit your form data and resume the paused workflow down its success branch.'
            : confirmAction === 'reject'
              ? 'This will mark the task as rejected and resume the workflow down its failure branch.'
              : 'The selected user will become the new assignee and receive a task notification.'
        }
        confirmLabel={
          confirmAction === 'complete'
            ? 'Complete Task'
            : confirmAction === 'reject'
              ? 'Reject Task'
              : 'Reassign'
        }
        variant={confirmAction === 'reject' ? 'danger' : 'default'}
        loading={actMutation.isPending || reassignMutation.isPending}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          if (confirmAction === 'complete' || confirmAction === 'reject') {
            actMutation.mutate(confirmAction, { onSettled: () => setConfirmAction(null) });
          } else if (confirmAction === 'reassign') {
            reassignMutation.mutate(undefined, { onSettled: () => setConfirmAction(null) });
          }
        }}
      />
    </div>
  );
}
