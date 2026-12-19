'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { apiRequest } from '@/lib/api-client';

interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  status: 'PENDING' | 'COMPLETED' | 'REJECTED';
  assigneeUserId: string;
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
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>('');
  const [selectedStatus, setSelectedStatus] = useState<string>('');

  const { data: workflowsRes } = useQuery({
    queryKey: ['workflows'],
    queryFn: () => apiRequest<WorkflowOption[]>('/api/v1/workflows'),
  });

  const params = new URLSearchParams();
  if (selectedWorkflowId) params.set('workflowId', selectedWorkflowId);
  if (selectedStatus) params.set('status', selectedStatus);
  const querySuffix = params.toString() ? `?${params.toString()}` : '';

  const { data: tasksRes, isLoading } = useQuery({
    queryKey: ['tasks', selectedWorkflowId, selectedStatus],
    queryFn: () => apiRequest<TaskRow[]>(`/api/v1/tasks${querySuffix}`),
  });

  return (
    <div className="p-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950">Task Inbox</h1>
          <p className="text-sm text-neutral-500">
            Human-in-the-loop tasks paused during workflow execution
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <div className="w-56">
            <label className="mb-1 block text-xs font-medium text-neutral-700">
              Filter by Workflow
            </label>
            <select
              value={selectedWorkflowId}
              onChange={(e) => setSelectedWorkflowId(e.target.value)}
              className="h-9 w-full rounded-xl border border-neutral-200/80 bg-white/80 px-3 text-sm text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
            >
              <option value="">All Workflows</option>
              {(workflowsRes?.data ?? []).map((wf) => (
                <option key={wf.id} value={wf.id}>
                  {wf.name}
                </option>
              ))}
            </select>
          </div>

          <div className="w-44">
            <label className="mb-1 block text-xs font-medium text-neutral-700">
              Filter by Status
            </label>
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="h-9 w-full rounded-xl border border-neutral-200/80 bg-white/80 px-3 text-sm text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
            >
              <option value="">All Statuses</option>
              <option value="PENDING">PENDING</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="REJECTED">REJECTED</option>
            </select>
          </div>
        </div>
      </div>

      {isLoading && <p className="text-sm text-neutral-500">Loading tasks...</p>}

      <div className="space-y-3">
        {(tasksRes?.data ?? []).map((task) => (
          <Card key={task.id}>
            <CardContent className="flex items-center justify-between gap-4">
              <div>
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
                </div>
                {task.description && (
                  <p className="mt-1 text-xs text-neutral-500">{task.description}</p>
                )}
              </div>
              <Link href={`/dashboard/tasks/${task.id}`}>
                <Button size="sm" variant="outline">
                  Open Form
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </CardContent>
          </Card>
        ))}
        {(tasksRes?.data ?? []).length === 0 && !isLoading && (
          <p className="text-sm text-neutral-500">No tasks found.</p>
        )}
      </div>
    </div>
  );
}
