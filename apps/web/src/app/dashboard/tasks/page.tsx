'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, User } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { apiRequest, getStoredUser } from '@/lib/api-client';

interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  status: 'PENDING' | 'COMPLETED' | 'REJECTED';
  assigneeUserId: string;
  assigneeName?: string | null;
  workflowRunId: string;
  workflowId?: string;
  workflowName?: string;
  createdAt: string;
}

interface WorkflowOption {
  id: string;
  name: string;
}

export default function TasksPage() {
  const currentUser = getStoredUser();
  const isAdmin = currentUser?.role === 'TENANT_ADMIN';

  const [scope, setScope] = useState<'all' | 'mine'>(isAdmin ? 'all' : 'mine');
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>('');
  const [selectedStatus, setSelectedStatus] = useState<string>('');

  const { data: workflowsRes } = useQuery({
    queryKey: ['workflows'],
    queryFn: () => apiRequest<WorkflowOption[]>('/api/v1/workflows'),
  });

  const { data: settingsRes } = useQuery({
    queryKey: ['tenant-settings'],
    queryFn: () => apiRequest<{ timezone: string }>('/api/v1/tenant/settings'),
    staleTime: 60_000,
  });

  const tenantTimezone = settingsRes?.data?.timezone || 'UTC';

  function formatTenantTimestamp(iso: string): string {
    try {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: tenantTimezone,
      }).format(new Date(iso));
    } catch {
      return new Date(iso).toLocaleString();
    }
  }

  const params = new URLSearchParams();
  if (isAdmin) params.set('scope', scope);
  if (selectedWorkflowId) params.set('workflowId', selectedWorkflowId);
  if (selectedStatus) params.set('status', selectedStatus);
  const querySuffix = params.toString() ? `?${params.toString()}` : '';

  const { data: tasksRes, isLoading } = useQuery({
    queryKey: ['tasks', isAdmin ? scope : 'mine', selectedWorkflowId, selectedStatus],
    queryFn: () => apiRequest<TaskRow[]>(`/api/v1/tasks${querySuffix}`),
  });

  return (
    <div className="p-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950">Task Inbox</h1>
          <p className="text-sm text-neutral-500">
            {isAdmin
              ? 'Review your assigned tasks or monitor all tasks across your workspace'
              : 'Human-in-the-loop tasks assigned to you'}
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          {isAdmin && (
            <div className="inline-flex h-9 items-center rounded-xl border border-white bg-white/75 p-1 backdrop-blur-xl ring-1 ring-neutral-950/[0.06] shadow-xs">
              <button
                type="button"
                onClick={() => setScope('mine')}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition-all cursor-pointer ${
                  scope === 'mine'
                    ? 'bg-neutral-950 text-white shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                My Tasks
              </button>
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition-all cursor-pointer ${
                  scope === 'all'
                    ? 'bg-neutral-950 text-white shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                All Tasks
              </button>
            </div>
          )}

          <div className="w-56">
            <label className="mb-1 block text-xs font-medium text-neutral-700">
              Filter by Workflow
            </label>
            <Select
              value={selectedWorkflowId}
              onChange={(e) => setSelectedWorkflowId(e.target.value)}
            >
              <option value="">All Workflows</option>
              {(workflowsRes?.data ?? []).map((wf) => (
                <option key={wf.id} value={wf.id}>
                  {wf.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="w-44">
            <label className="mb-1 block text-xs font-medium text-neutral-700">
              Filter by Status
            </label>
            <Select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="PENDING">PENDING</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="REJECTED">REJECTED</option>
            </Select>
          </div>
        </div>
      </div>

      {isLoading && (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <Card key={i}>
              <CardContent className="flex items-center justify-between gap-4 animate-pulse">
                <div className="space-y-2">
                  <div className="h-4 w-48 rounded-md bg-neutral-950/[0.08]" />
                  <div className="h-3 w-72 rounded-md bg-neutral-950/[0.05]" />
                </div>
                <div className="h-8 w-24 rounded-lg bg-neutral-950/[0.06]" />
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="space-y-3">
        {(tasksRes?.data ?? []).map((task) => (
          <Card key={task.id}>
            <CardContent className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-neutral-950">{task.title}</h3>
                  {task.workflowName && (
                    <Badge variant="outline">{task.workflowName}</Badge>
                  )}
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
                  {isAdmin && scope === 'all' && task.assigneeName && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-neutral-950/[0.04] px-2 py-0.5 text-[11px] font-medium text-neutral-700 ring-1 ring-neutral-950/[0.06]">
                      <User className="h-3 w-3 text-neutral-500" />
                      {task.assigneeName}
                    </span>
                  )}
                </div>
                {task.description && (
                  <p className="mt-1 text-xs text-neutral-500">{task.description}</p>
                )}
                <p className="mt-1 font-mono text-[11px] text-neutral-400">
                  Created {formatTenantTimestamp(task.createdAt)} · {tenantTimezone}
                </p>
              </div>
              <Link href={`/dashboard/tasks/${task.id}`} className="shrink-0">
                <Button size="sm" variant="outline">
                  Open Form
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </CardContent>
          </Card>
        ))}
        {(tasksRes?.data ?? []).length === 0 && !isLoading && (
          <Card>
            <CardContent className="py-10 text-center text-sm text-neutral-500">
              {isAdmin && scope === 'mine'
                ? 'No tasks are assigned to you right now.'
                : 'No tasks found.'}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
