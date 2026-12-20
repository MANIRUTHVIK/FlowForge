'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Plus, Trash2 } from 'lucide-react';
import type { TaskFieldDefinition, TaskFieldType } from '@flowforge/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { apiRequest, getStoredUser } from '@/lib/api-client';

interface TaskTypeRow {
  id: string;
  name: string;
  description: string | null;
  fieldsJson: TaskFieldDefinition[];
  createdAt: string;
}

interface DraftField {
  name: string;
  label: string;
  type: TaskFieldType;
  required: boolean;
  defaultValue: string;
  optionsText: string;
}

const FIELD_TYPES: Array<{ value: TaskFieldType; label: string }> = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'single-select', label: 'Single Select' },
  { value: 'multi-select', label: 'Multi Select' },
  { value: 'file_upload', label: 'File Upload' },
  { value: 'user_picker', label: 'User Picker' },
];

function emptyField(): DraftField {
  return {
    name: '',
    label: '',
    type: 'text',
    required: false,
    defaultValue: '',
    optionsText: '',
  };
}

export default function TaskTypesPage() {
  const queryClient = useQueryClient();
  const isAdmin = getStoredUser()?.role === 'TENANT_ADMIN';
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [fields, setFields] = useState<DraftField[]>([emptyField()]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TaskTypeRow | null>(null);

  const { data: taskTypesRes, isLoading } = useQuery({
    queryKey: ['task-types'],
    queryFn: () => apiRequest<TaskTypeRow[]>('/api/v1/task-types'),
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const normalizedFields: TaskFieldDefinition[] = fields.map((f) => {
        const isSelect = f.type === 'single-select' || f.type === 'multi-select';
        const options = isSelect
          ? f.optionsText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;
        let defaultValue: TaskFieldDefinition['defaultValue'] = undefined;
        if (f.defaultValue.trim() !== '') {
          defaultValue =
            f.type === 'number'
              ? Number(f.defaultValue)
              : f.type === 'multi-select'
                ? f.defaultValue.split(',').map((s) => s.trim()).filter(Boolean)
                : f.defaultValue;
        }
        return {
          name: f.name.trim(),
          label: f.label.trim(),
          type: f.type,
          required: f.required,
          ...(defaultValue !== undefined ? { defaultValue } : {}),
          ...(options && options.length > 0 ? { options } : {}),
        };
      });

      return apiRequest('/api/v1/task-types', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          fields: normalizedFields,
        }),
      });
    },
    onSuccess: (res) => {
      if (!res.success) {
        setErrorMsg(res.message ?? res.error ?? 'Failed to create task type');
        return;
      }
      setErrorMsg(null);
      setName('');
      setDescription('');
      setFields([emptyField()]);
      queryClient.invalidateQueries({ queryKey: ['task-types'] });
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/v1/task-types/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['task-types'] });
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    },
  });

  function updateField(index: number, patch: Partial<DraftField>) {
    setFields((prev) => prev.map((f, i) => (i === index ? { ...f, ...patch } : f)));
  }

  return (
    <div className="p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-950">Task Types</h1>
        <p className="text-sm text-neutral-500">
          Define reusable human task form schemas for Task Nodes in your workflows
        </p>
      </div>

      {!isAdmin && (
        <div className="flex items-center gap-2 rounded-xl border border-neutral-950/[0.06] bg-white/80 px-3.5 py-2.5 text-xs text-neutral-600 backdrop-blur-xl ring-1 ring-neutral-950/[0.04]">
          <Lock className="h-3.5 w-3.5 shrink-0 text-neutral-500" />
          <span>Read-only view — only a Tenant Admin can create or delete Task Types.</span>
        </div>
      )}

      {isAdmin && (
      <Card>
        <CardHeader>
          <h2 className="text-sm font-semibold text-slate-900">Create Task Type</h2>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setErrorMsg(null);
              createMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Task Type Name
                </label>
                <Input
                  placeholder="e.g. Lead Manual Review"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Description (optional)
                </label>
                <Input
                  placeholder="When is this task used?"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Form Fields</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setFields((prev) => [...prev, emptyField()])}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Field
                </Button>
              </div>

              {fields.map((field, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5"
                >
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        Field Key (identifier)
                      </label>
                      <Input
                        placeholder="e.g. notes"
                        value={field.name}
                        onChange={(e) => updateField(idx, { name: e.target.value })}
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        Display Label
                      </label>
                      <Input
                        placeholder="e.g. Review Notes"
                        value={field.label}
                        onChange={(e) => updateField(idx, { label: e.target.value })}
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        Field Type
                      </label>
                      <Select
                        value={field.type}
                        onChange={(e) => updateField(idx, { type: e.target.value as TaskFieldType })}
                      >
                        {FIELD_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="flex items-end justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-xs text-slate-700 pb-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={field.required}
                          onChange={(e) => updateField(idx, { required: e.target.checked })}
                        />
                        Required
                      </label>
                      {fields.length > 1 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setFields((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        Default Value (optional)
                      </label>
                      <Input
                        placeholder="Optional default value"
                        value={field.defaultValue}
                        onChange={(e) => updateField(idx, { defaultValue: e.target.value })}
                      />
                    </div>
                    {(field.type === 'single-select' || field.type === 'multi-select') && (
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          Options (comma-separated)
                        </label>
                        <Input
                          placeholder="Approve, Follow Up, Reject"
                          value={field.optionsText}
                          onChange={(e) => updateField(idx, { optionsText: e.target.value })}
                          required
                        />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {errorMsg && (
              <p className="rounded-md bg-rose-50 p-2.5 text-xs text-rose-700">{errorMsg}</p>
            )}

            <Button type="submit" disabled={createMutation.isPending}>
              <Plus className="h-4 w-4" />
              {createMutation.isPending ? 'Creating...' : 'Create Task Type'}
            </Button>
          </form>
        </CardContent>
      </Card>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {isLoading &&
          [0, 1].map((i) => (
            <Card key={i}>
              <CardHeader className="animate-pulse space-y-2">
                <div className="h-5 w-40 rounded-md bg-neutral-950/[0.08]" />
                <div className="h-3.5 w-56 rounded-md bg-neutral-950/[0.05]" />
              </CardHeader>
              <CardContent className="animate-pulse space-y-2">
                <div className="h-8 w-full rounded-lg bg-neutral-950/[0.04]" />
                <div className="h-8 w-full rounded-lg bg-neutral-950/[0.04]" />
              </CardContent>
            </Card>
          ))}
        {(taskTypesRes?.data ?? []).map((tt) => (
          <Card key={tt.id}>
            <CardHeader className="flex flex-row items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">{tt.name}</h3>
                {tt.description && (
                  <p className="text-xs text-slate-500 mt-0.5">{tt.description}</p>
                )}
              </div>
              {isAdmin && (
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => setDeleteTarget(tt)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-1.5">
              {(tt.fieldsJson ?? []).map((f) => (
                <div
                  key={f.name}
                  className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5 text-xs"
                >
                  <span>
                    <span className="font-medium text-slate-800">{f.label}</span>{' '}
                    <code className="font-mono text-[11px] text-slate-500">({f.name})</code>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline">{f.type}</Badge>
                    {f.required && <Badge variant="warning">required</Badge>}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title={`Delete task type "${deleteTarget?.name ?? ''}"?`}
        description="Workflows referencing this task type will no longer be able to create new tasks of this type."
        confirmLabel="Delete Task Type"
        variant="danger"
        loading={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteMutation.mutate(deleteTarget.id, {
            onSettled: () => setDeleteTarget(null),
          });
        }}
      />
    </div>
  );
}
