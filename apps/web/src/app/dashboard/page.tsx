'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Copy, ExternalLink, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { API_BASE_URL, apiRequest } from '@/lib/api-client';

interface WorkflowRow {
  id: string;
  name: string;
  description: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  webhookToken: string;
  publishedVersionId: string | null;
  updatedAt: string;
}

export default function WorkflowsPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [confirmAction, setConfirmAction] = useState<{
    id: string;
    name: string;
    action: 'archive' | 'delete';
  } | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);

  const { data: workflowsRes, isLoading } = useQuery({
    queryKey: ['workflows'],
    queryFn: () => apiRequest<WorkflowRow[]>('/api/v1/workflows'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/workflows', {
        method: 'POST',
        body: JSON.stringify({ name, description: description || undefined }),
      }),
    onSuccess: (res) => {
      if (res.success) {
        setName('');
        setDescription('');
        queryClient.invalidateQueries({ queryKey: ['workflows'] });
      }
    },
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'duplicate' | 'archive' | 'delete' }) => {
      if (action === 'delete') {
        return apiRequest(`/api/v1/workflows/${id}`, { method: 'DELETE' });
      }
      return apiRequest(`/api/v1/workflows/${id}/${action}`, { method: 'POST' });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workflows'] }),
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, newName }: { id: string; newName: string }) =>
      apiRequest(`/api/v1/workflows/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: newName }),
      }),
    onSuccess: (res) => {
      if (res.success) {
        setRenameTarget(null);
        queryClient.invalidateQueries({ queryKey: ['workflows'] });
        queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
      }
    },
  });

  return (
    <div className="p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-950">Workflows</h1>
        <p className="text-sm text-neutral-600">
          Build, version, publish, and trigger automated workflows
        </p>
      </div>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-semibold text-neutral-950">Create New Workflow</h2>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="flex flex-col gap-3 sm:flex-row"
          >
            <Input
              placeholder="Workflow name (e.g. Payment Failed Escalation)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <Input
              placeholder="Optional description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <Button type="submit" disabled={createMutation.isPending} className="shrink-0">
              <Plus className="h-4 w-4" />
              Create
            </Button>
          </form>
        </CardContent>
      </Card>

      {isLoading && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <Card key={i}>
              <CardContent className="space-y-4 animate-pulse">
                <div className="flex items-center gap-2">
                  <div className="h-5 w-36 rounded-md bg-neutral-950/[0.08]" />
                  <div className="h-5 w-16 rounded-full bg-neutral-950/[0.05]" />
                </div>
                <div className="h-10 w-full rounded-lg bg-neutral-950/[0.04]" />
                <div className="flex gap-2">
                  <div className="h-8 w-28 rounded-lg bg-neutral-950/[0.08]" />
                  <div className="h-8 w-20 rounded-lg bg-neutral-950/[0.05]" />
                  <div className="h-8 w-20 rounded-lg bg-neutral-950/[0.05]" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {!isLoading && (workflowsRes?.data ?? []).length === 0 && (
        <Card>
          <CardContent className="py-10 text-center text-sm text-neutral-500">
            No workflows yet. Create your first workflow above to open the visual builder.
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {(workflowsRes?.data ?? []).map((wf) => (
          <Card key={wf.id}>
            <CardContent className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-neutral-950">{wf.name}</h3>
                    <Badge variant={wf.status === 'ACTIVE' ? 'success' : 'default'}>
                      {wf.status}
                    </Badge>
                    {wf.publishedVersionId ? (
                      <Badge variant="outline">Published</Badge>
                    ) : (
                      <Badge variant="warning">Draft Only</Badge>
                    )}
                  </div>
                  {wf.description && (
                    <p className="mt-1 text-xs text-neutral-600">{wf.description}</p>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-neutral-950/[0.06] bg-neutral-950/[0.03] px-3 py-2 text-xs text-neutral-600">
                <span className="font-medium text-neutral-800">Webhook URL: </span>
                <code className="break-all font-mono">
                  {API_BASE_URL}/api/v1/webhooks/{wf.webhookToken}
                </code>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/dashboard/workflows/${wf.id}`}>
                  <Button size="sm">
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open Builder
                  </Button>
                </Link>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setRenameTarget({ id: wf.id, name: wf.name })}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Rename
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => actionMutation.mutate({ id: wf.id, action: 'duplicate' })}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Duplicate
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmAction({ id: wf.id, name: wf.name, action: 'archive' })}
                >
                  <Archive className="h-3.5 w-3.5" />
                  Archive
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Delete ${wf.name}`}
                  className="h-8 w-8 rounded-lg p-0 text-neutral-400 hover:bg-rose-50 hover:text-rose-600"
                  onClick={() => setConfirmAction({ id: wf.id, name: wf.name, action: 'delete' })}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.action === 'delete'
            ? `Delete workflow "${confirmAction.name}"?`
            : `Archive workflow "${confirmAction?.name ?? ''}"?`
        }
        description={
          confirmAction?.action === 'delete'
            ? 'This will permanently delete the workflow, its versions, and execution history. This action cannot be undone.'
            : 'Archiving this workflow will stop inbound webhook triggers from starting new runs.'
        }
        confirmLabel={confirmAction?.action === 'delete' ? 'Delete Workflow' : 'Archive'}
        variant="danger"
        loading={actionMutation.isPending}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          if (!confirmAction) return;
          actionMutation.mutate(
            { id: confirmAction.id, action: confirmAction.action },
            { onSettled: () => setConfirmAction(null) },
          );
        }}
      />

      {renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/35 p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!renameTarget.name.trim()) return;
              renameMutation.mutate({ id: renameTarget.id, newName: renameTarget.name.trim() });
            }}
            className="w-full max-w-md rounded-2xl border border-white bg-white/90 p-5 shadow-2xl ring-1 ring-neutral-950/[0.08] backdrop-blur-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-neutral-950">Rename Workflow</h3>
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                Workflow Name
              </label>
              <Input
                value={renameTarget.name}
                onChange={(e) =>
                  setRenameTarget((prev) => (prev ? { ...prev, name: e.target.value } : null))
                }
                placeholder="Enter workflow name"
                required
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setRenameTarget(null)}
                disabled={renameMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={renameMutation.isPending}>
                {renameMutation.isPending ? 'Saving...' : 'Save Name'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
