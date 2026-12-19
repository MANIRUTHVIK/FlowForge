'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { apiRequest } from '@/lib/api-client';

interface RunRow {
  id: string;
  workflowId: string;
  status: string;
  createdAt: string;
  completedAt: string | null;
}

interface WorkflowOption {
  id: string;
  name: string;
}

export default function RunsPage() {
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

  const { data: runsRes, isLoading } = useQuery({
    queryKey: ['runs', selectedWorkflowId, selectedStatus],
    queryFn: () => apiRequest<RunRow[]>(`/api/v1/runs${querySuffix}`),
    refetchInterval: 5000,
  });

  const workflowNames = new Map((workflowsRes?.data ?? []).map((w) => [w.id, w.name]));

  function badgeVariant(status: string) {
    if (status === 'COMPLETED') return 'success';
    if (status === 'FAILED' || status === 'CANCELLED') return 'danger';
    if (status === 'WAITING_FOR_TASK') return 'warning';
    return 'default';
  }

  return (
    <div className="p-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950">Run History</h1>
          <p className="text-sm text-neutral-500">
            Inspect execution statuses and step-by-step node outputs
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

          <div className="w-48">
            <label className="mb-1 block text-xs font-medium text-neutral-700">
              Filter by Status
            </label>
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="h-9 w-full rounded-xl border border-neutral-200/80 bg-white/80 px-3 text-sm text-neutral-950 focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10"
            >
              <option value="">All Statuses</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="WAITING_FOR_TASK">WAITING_FOR_TASK</option>
              <option value="RUNNING">RUNNING</option>
              <option value="QUEUED">QUEUED</option>
              <option value="FAILED">FAILED</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>
        </div>
      </div>

      {isLoading && <p className="text-sm text-neutral-500">Loading runs...</p>}

      {!isLoading && (runsRes?.data ?? []).length === 0 && (
        <p className="text-sm text-neutral-500">No workflow runs found for this filter.</p>
      )}

      <div className="space-y-3">
        {(runsRes?.data ?? []).map((run) => (
          <Card key={run.id}>
            <CardContent className="flex items-center justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-neutral-950">
                    {workflowNames.get(run.workflowId) ?? 'Workflow'}
                  </span>
                  <code className="font-mono text-xs text-neutral-500">{run.id}</code>
                  <Badge variant={badgeVariant(run.status)}>{run.status}</Badge>
                </div>
                <p className="mt-1 text-xs text-neutral-500">
                  Started: {new Date(run.createdAt).toLocaleString()}
                </p>
              </div>
              <Link href={`/dashboard/runs/${run.id}`}>
                <Button size="sm" variant="outline">
                  Inspect
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
