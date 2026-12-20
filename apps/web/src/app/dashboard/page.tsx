'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  Check,
  Copy,
  ExternalLink,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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

function formatUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function WorkflowsPage() {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'ARCHIVED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<{
    wf: WorkflowRow;
    top: number;
    left: number;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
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

  const allWorkflows = workflowsRes?.data ?? [];

  const counts = useMemo(() => {
    const active = allWorkflows.filter((w) => w.status === 'ACTIVE').length;
    const archived = allWorkflows.filter((w) => w.status === 'ARCHIVED').length;
    return { all: allWorkflows.length, active, archived };
  }, [allWorkflows]);

  const filteredWorkflows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allWorkflows.filter((w) => {
      if (statusFilter !== 'ALL' && w.status !== statusFilter) return false;
      if (!q) return true;
      return (
        w.name.toLowerCase().includes(q) ||
        (w.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [allWorkflows, statusFilter, searchQuery]);

  useEffect(() => {
    if (!openMenu) return;
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    }
    function handleClose() {
      setOpenMenu(null);
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpenMenu(null);
    }
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('resize', handleClose);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('resize', handleClose);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openMenu]);

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/workflows', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), description: description.trim() || undefined }),
      }),
    onSuccess: (res) => {
      if (res.success) {
        setName('');
        setDescription('');
        setCreateOpen(false);
        queryClient.invalidateQueries({ queryKey: ['workflows'] });
        queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    },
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
    <div className="p-8 space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950">Workflows</h1>
          <p className="text-sm text-neutral-600">
            Build, version, publish, and trigger automated workflows
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New Workflow
        </Button>
      </div>

      {/* Filter & Search Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-white bg-white/75 p-1 backdrop-blur-xl ring-1 ring-neutral-950/[0.06] shadow-xs">
          {(
            [
              { key: 'ALL', label: `All (${counts.all})` },
              { key: 'ACTIVE', label: `Active (${counts.active})` },
              { key: 'ARCHIVED', label: `Archived (${counts.archived})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                statusFilter === tab.key
                  ? 'bg-neutral-950 text-white shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-950'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search workflows..."
            className="pl-8"
          />
        </div>
      </div>

      {/* Loading Skeletons */}
      {isLoading && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <Card key={i}>
              <CardContent className="space-y-4 animate-pulse">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-5 w-40 rounded-md bg-neutral-950/[0.08]" />
                  <div className="h-5 w-28 rounded-full bg-neutral-950/[0.05]" />
                </div>
                <div className="h-9 w-full rounded-xl bg-neutral-950/[0.04]" />
                <div className="flex items-center justify-between">
                  <div className="h-4 w-24 rounded-md bg-neutral-950/[0.05]" />
                  <div className="h-8 w-28 rounded-lg bg-neutral-950/[0.08]" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Empty States */}
      {!isLoading && allWorkflows.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <p className="text-sm font-medium text-neutral-800">No workflows yet</p>
            <p className="max-w-sm text-xs text-neutral-500">
              Create your first workflow to open the visual builder and start automating.
            </p>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Create First Workflow
            </Button>
          </CardContent>
        </Card>
      )}

      {!isLoading && allWorkflows.length > 0 && filteredWorkflows.length === 0 && (
        <Card>
          <CardContent className="py-10 text-center text-sm text-neutral-500">
            No workflows match your current filter.
          </CardContent>
        </Card>
      )}

      {/* 3-Band Workflow Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {filteredWorkflows.map((wf) => {
          const webhookUrl = `${API_BASE_URL}/api/v1/webhooks/${wf.webhookToken}`;
          const isCopied = copiedId === wf.id;
          return (
            <Card key={wf.id}>
              <CardContent className="flex flex-col gap-4">
                {/* Band 1: Header (Title Left / Status Badges Right) */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-base font-semibold tracking-tight text-neutral-950">
                      {wf.name}
                    </h3>
                    {wf.description && (
                      <p className="mt-0.5 line-clamp-1 text-xs text-neutral-500">
                        {wf.description}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge variant={wf.status === 'ACTIVE' ? 'success' : 'default'}>
                      {wf.status}
                    </Badge>
                    {wf.publishedVersionId ? (
                      <Badge variant="outline">Published</Badge>
                    ) : (
                      <Badge variant="warning">Draft Only</Badge>
                    )}
                  </div>
                </div>

                {/* Band 2: Single-Line Webhook Bar + 1-Click Copy */}
                <div className="flex items-center gap-2 rounded-xl border border-neutral-950/[0.06] bg-neutral-950/[0.03] px-2.5 py-2">
                  <span className="shrink-0 rounded-md bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-neutral-700 ring-1 ring-neutral-950/[0.06]">
                    POST
                  </span>
                  <code className="min-w-0 flex-1 truncate font-mono text-xs text-neutral-600">
                    {webhookUrl}
                  </code>
                  <button
                    type="button"
                    title="Copy webhook URL"
                    aria-label={`Copy webhook URL for ${wf.name}`}
                    onClick={() => {
                      navigator.clipboard.writeText(webhookUrl);
                      setCopiedId(wf.id);
                      setTimeout(() => setCopiedId((c) => (c === wf.id ? null : c)), 1500);
                    }}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-neutral-500 hover:bg-white hover:text-neutral-950 hover:ring-1 hover:ring-neutral-950/[0.06] cursor-pointer transition-all"
                  >
                    {isCopied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                {/* Band 3: Footer (Updated Timestamp / Primary CTA + Overflow Menu) */}
                <div className="flex items-center justify-between gap-3 pt-0.5">
                  <span className="text-[11px] text-neutral-400">
                    Updated {formatUpdatedAt(wf.updatedAt)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Link href={`/dashboard/workflows/${wf.id}`}>
                      <Button size="sm">
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open Builder
                      </Button>
                    </Link>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`More actions for ${wf.name}`}
                      className="h-8 w-8 rounded-lg p-0"
                      onClick={(e) => {
                        const rect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect();
                        setOpenMenu((curr) =>
                          curr?.wf.id === wf.id
                            ? null
                            : {
                                wf,
                                top: rect.bottom + 6,
                                left: Math.max(12, rect.right - 160),
                              },
                        );
                      }}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Portaled Overflow Menu */}
      {openMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            style={{ position: 'fixed', top: openMenu.top, left: openMenu.left, width: 160 }}
            className="z-[100] rounded-xl border border-white bg-white/92 p-1 backdrop-blur-2xl ring-1 ring-neutral-950/[0.08] shadow-[0_14px_38px_rgba(0,0,0,0.12),inset_0_1px_0_0_rgba(255,255,255,0.9)]"
          >
            <button
              type="button"
              onClick={() => {
                setRenameTarget({ id: openMenu.wf.id, name: openMenu.wf.name });
                setOpenMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-neutral-700 hover:bg-neutral-950/[0.06] hover:text-neutral-950 cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
              Rename
            </button>
            <button
              type="button"
              onClick={() => {
                actionMutation.mutate({ id: openMenu.wf.id, action: 'duplicate' });
                setOpenMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-neutral-700 hover:bg-neutral-950/[0.06] hover:text-neutral-950 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Duplicate
            </button>
            {openMenu.wf.status === 'ACTIVE' && (
              <button
                type="button"
                onClick={() => {
                  setConfirmAction({ id: openMenu.wf.id, name: openMenu.wf.name, action: 'archive' });
                  setOpenMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-neutral-700 hover:bg-neutral-950/[0.06] hover:text-neutral-950 cursor-pointer"
              >
                <Archive className="h-3.5 w-3.5" />
                Archive
              </button>
            )}
            <div className="my-1 h-px bg-neutral-950/[0.06]" />
            <button
              type="button"
              onClick={() => {
                setConfirmAction({ id: openMenu.wf.id, name: openMenu.wf.name, action: 'delete' });
                setOpenMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>,
          document.body,
        )}

      {/* Create New Workflow Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/35 p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              createMutation.mutate();
            }}
            className="w-full max-w-md rounded-2xl border border-white bg-white/92 p-5 shadow-2xl ring-1 ring-neutral-950/[0.08] backdrop-blur-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-neutral-950">Create New Workflow</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-950/[0.05] hover:text-neutral-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  Workflow Name <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Payment Failed Escalation"
                  required
                  autoFocus
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  Description (optional)
                </label>
                <Input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What does this workflow automate?"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                disabled={createMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={createMutation.isPending}>
                <Plus className="h-3.5 w-3.5" />
                {createMutation.isPending ? 'Creating...' : 'Create Workflow'}
              </Button>
            </div>
          </form>
        </div>
      )}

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
            className="w-full max-w-md rounded-2xl border border-white bg-white/92 p-5 shadow-2xl ring-1 ring-neutral-950/[0.08] backdrop-blur-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-neutral-950">Rename Workflow</h3>
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-950/[0.05] hover:text-neutral-700 cursor-pointer"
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
