'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import type { TaskFieldDefinition } from '@flowforge/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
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
    return <div className="p-8 text-sm text-slate-500">Loading task...</div>;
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
    <div className="mx-auto max-w-7xl p-6">
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:items-start">
        {/* Left: Task Form */}
        <div className="space-y-6">
          <Card>
          <CardHeader className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-bold text-slate-900">{task.title}</h1>
              <p className="mt-1 text-xs text-slate-500">Task Type: {taskType.name}</p>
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
            {task.description && <p className="text-sm text-slate-600">{task.description}</p>}

          {taskType.fieldsJson.map((field) => {
            const val = formData[field.name];
            return (
              <div key={field.name} className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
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
                  <select
                    disabled={!isPending}
                    className="h-9 w-full rounded-xl border border-neutral-200/80 bg-white/80 px-2.5 text-sm text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
                    value={String(val ?? '')}
                    onChange={(e) => setFormData((p) => ({ ...p, [field.name]: e.target.value }))}
                  >
                    <option value="">Select...</option>
                    {(field.options ?? []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                )}

                {field.type === 'multi-select' && (
                  <div className="flex flex-wrap gap-2">
                    {(field.options ?? []).map((opt) => {
                      const arr = Array.isArray(val) ? (val as string[]) : [];
                      const checked = arr.includes(opt);
                      return (
                        <label key={opt} className="flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            disabled={!isPending}
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...arr, opt]
                                : arr.filter((x) => x !== opt);
                              setFormData((p) => ({ ...p, [field.name]: next }));
                            }}
                          />
                          {opt}
                        </label>
                      );
                    })}
                  </div>
                )}

                {field.type === 'file_upload' && (
                  <div className="space-y-1">
                    {isPending && (
                      <input
                        type="file"
                        className="text-xs"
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
                  <select
                    disabled={!isPending}
                    className="h-9 w-full rounded-xl border border-neutral-200/80 bg-white/80 px-2.5 text-sm text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
                    value={String(val ?? '')}
                    onChange={(e) => setFormData((p) => ({ ...p, [field.name]: e.target.value }))}
                  >
                    <option value="">Select user...</option>
                    {(usersRes?.data ?? []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            );
          })}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Comment</label>
            <Input
              disabled={!isPending}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Optional decision notes"
            />
          </div>

          {feedback && (
            <div className="rounded bg-slate-100 p-2.5 text-xs text-slate-700">{feedback}</div>
          )}

          {isPending && (
            <div className="space-y-2 pt-2">
              {hasMissingRequired && (
                <p className="text-[11px] text-amber-700">
                  Please fill all required (<span className="text-rose-600">*</span>) fields to complete or reject this task.
                </p>
              )}
              <div className="flex gap-3">
                <Button
                  onClick={() => setConfirmAction('complete')}
                  disabled={actMutation.isPending || hasMissingRequired}
                >
                  Complete (Success Branch)
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => setConfirmAction('reject')}
                  disabled={actMutation.isPending || hasMissingRequired}
                >
                  Reject (Failure Branch)
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {isPending && currentUser?.role === 'TENANT_ADMIN' && (
        <Card>
          <CardHeader>
            <h2 className="text-sm font-semibold text-slate-900">Admin Reassignment</h2>
          </CardHeader>
          <CardContent className="flex gap-2">
            <select
              className="h-9 flex-1 rounded-xl border border-neutral-200/80 bg-white/80 px-2.5 text-sm text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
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
            </select>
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
        <div className="space-y-4">
          <Card className="flex max-h-[calc(100vh-3rem)] flex-col">
            <CardHeader className="flex shrink-0 flex-row items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Workflow Run Details</h2>
                {run && (
                  <p className="font-mono text-[11px] text-slate-500 mt-0.5">{run.id}</p>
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
                <p className="text-xs text-slate-500">Loading workflow run...</p>
              ) : (
                <>
                  <div>
                    <p className="mb-1 text-xs font-semibold text-slate-700">
                      Trigger Input Payload
                    </p>
                    <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                      {JSON.stringify(run.triggerPayload ?? {}, null, 2)}
                    </pre>
                  </div>

                  {run.errorMessage && (
                    <div className="rounded-md bg-rose-50 p-3 text-xs text-rose-700">
                      {run.errorMessage}
                    </div>
                  )}

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-700">
                      Step-by-Step Node Executions
                    </p>
                    {nodeRuns.map((nr) => (
                      <div
                        key={nr.id}
                        className="rounded-md border border-slate-200 bg-slate-50/60 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <code className="font-mono text-xs font-semibold text-slate-800">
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
                          <span className="text-[11px] text-slate-400">Attempt #{nr.attempt}</span>
                        </div>
                        {nr.errorMessage && (
                          <p className="text-xs text-rose-600">{nr.errorMessage}</p>
                        )}
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                          <div>
                            <p className="mb-1 text-[10px] font-semibold uppercase text-slate-500">
                              Input
                            </p>
                            <pre className="overflow-x-auto rounded bg-white p-2 font-mono text-[11px] border border-slate-100">
                              {JSON.stringify(nr.inputJson, null, 2)}
                            </pre>
                          </div>
                          <div>
                            <p className="mb-1 text-[10px] font-semibold uppercase text-slate-500">
                              Output
                            </p>
                            <pre className="overflow-x-auto rounded bg-white p-2 font-mono text-[11px] border border-slate-100">
                              {JSON.stringify(nr.outputJson, null, 2)}
                            </pre>
                          </div>
                        </div>
                      </div>
                    ))}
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
