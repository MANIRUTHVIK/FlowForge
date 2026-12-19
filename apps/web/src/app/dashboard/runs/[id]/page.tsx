'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { apiRequest, getStoredUser } from '@/lib/api-client';
import { useRunStream } from '@/lib/use-run-stream';

interface RunDetailResponse {
  run: {
    id: string;
    status: string;
    triggerPayload: Record<string, unknown>;
    outputJson: Record<string, unknown> | null;
    errorMessage: string | null;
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

export default function RunDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const currentUser = getStoredUser();
  const [confirmCancel, setConfirmCancel] = useState(false);

  useRunStream(id);

  const { data: res, isLoading } = useQuery({
    queryKey: ['run', id],
    queryFn: () => apiRequest<RunDetailResponse>(`/api/v1/runs/${id}`),
  });

  const cancelMutation = useMutation({
    mutationFn: () => apiRequest(`/api/v1/runs/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['run', id] });
      queryClient.invalidateQueries({ queryKey: ['runs'] });
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  if (isLoading || !res?.data) {
    return <div className="p-8 text-sm text-slate-500">Loading run details...</div>;
  }

  const { run, nodeRuns } = res.data;
  const canCancel =
    currentUser?.role === 'TENANT_ADMIN' &&
    (run.status === 'WAITING_FOR_TASK' || run.status === 'QUEUED' || run.status === 'RUNNING');

  return (
    <div className="p-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-bold text-slate-900">Run {run.id}</h1>
          <Badge variant={run.status === 'COMPLETED' ? 'success' : run.status === 'FAILED' || run.status === 'CANCELLED' ? 'danger' : 'warning'}>
            {run.status}
          </Badge>
        </div>
        {canCancel && (
          <Button
            size="sm"
            variant="destructive"
            onClick={() => setConfirmCancel(true)}
            disabled={cancelMutation.isPending}
          >
            <XCircle className="h-3.5 w-3.5" />
            Cancel Run
          </Button>
        )}
      </div>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-semibold text-slate-900">Trigger Input Payload</h2>
        </CardHeader>
        <CardContent>
          <pre className="overflow-x-auto rounded bg-slate-900 p-3 text-xs text-slate-100">
            {JSON.stringify(run.triggerPayload, null, 2)}
          </pre>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">Step-by-Step Node Executions</h2>
        {nodeRuns.map((step) => (
          <Card key={step.id}>
            <CardHeader className="flex items-center justify-between py-3">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-slate-900">{step.nodeId}</span>
                <Badge variant="outline">{step.nodeType}</Badge>
                <Badge variant={step.status === 'COMPLETED' ? 'success' : step.status === 'FAILED' ? 'danger' : 'warning'}>
                  {step.status}
                </Badge>
              </div>
              <span className="text-xs text-slate-500">Attempt #{step.attempt}</span>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <p className="mb-1 text-xs font-medium text-slate-500">Input</p>
                <pre className="overflow-x-auto rounded bg-slate-50 p-2 text-xs">
                  {JSON.stringify(step.inputJson, null, 2)}
                </pre>
              </div>
              <div>
                <p className="mb-1 text-xs font-medium text-slate-500">Output</p>
                <pre className="overflow-x-auto rounded bg-slate-50 p-2 text-xs">
                  {JSON.stringify(step.outputJson, null, 2)}
                </pre>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <ConfirmDialog
        open={confirmCancel}
        title="Cancel this workflow run?"
        description="This will mark the run as CANCELLED and close any pending human tasks associated with it."
        confirmLabel="Cancel Run"
        variant="danger"
        loading={cancelMutation.isPending}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() =>
          cancelMutation.mutate(undefined, { onSettled: () => setConfirmCancel(false) })
        }
      />
    </div>
  );
}
