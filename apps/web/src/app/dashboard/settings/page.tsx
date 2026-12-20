'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Select } from '@/components/ui/select';
import { apiRequest, getStoredUser } from '@/lib/api-client';
import { formatRole } from '@/lib/utils';

const POPULAR_TIMEZONES = [
  { value: 'UTC', label: 'UTC (Coordinated Universal Time)' },
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST, UTC+05:30)' },
  { value: 'America/New_York', label: 'America/New_York (EST/EDT)' },
  { value: 'America/Chicago', label: 'America/Chicago (CST/CDT)' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles (PST/PDT)' },
  { value: 'Europe/London', label: 'Europe/London (GMT/BST)' },
  { value: 'Europe/Berlin', label: 'Europe/Berlin (CET/CEST)' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore (SGT, UTC+08:00)' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (JST, UTC+09:00)' },
  { value: 'Australia/Sydney', label: 'Australia/Sydney (AEST/AEDT)' },
];

export default function TenantSettingsPage() {
  const queryClient = useQueryClient();
  const isAdmin = getStoredUser()?.role === 'TENANT_ADMIN';
  const [timezone, setTimezone] = useState('UTC');
  const [rateLimit, setRateLimit] = useState('60');
  const [showTenantSecret, setShowTenantSecret] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'save_settings' }
    | { type: 'rotate_secret' }
    | { type: 'deactivate_user'; userId: string; name: string }
    | null
  >(null);

  const { data: settingsRes } = useQuery({
    queryKey: ['tenant-settings'],
    queryFn: () => apiRequest<{ timezone: string; rateLimitCeiling: number; webhookSigningSecret: string }>('/api/v1/tenant/settings'),
  });

  useEffect(() => {
    if (settingsRes?.data) {
      setTimezone(settingsRes.data.timezone);
      setRateLimit(String(settingsRes.data.rateLimitCeiling));
    }
  }, [settingsRes?.data]);

  const { data: usersRes } = useQuery({
    queryKey: ['tenant-users'],
    queryFn: () => apiRequest<Array<{ id: string; email: string; name: string; role: string; isActive: boolean }>>('/api/v1/tenant/users'),
  });

  const updateSettingsMutation = useMutation({
    mutationFn: (rotateWebhookSecret: boolean) =>
      apiRequest('/api/v1/tenant/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          timezone,
          rateLimitCeiling: Number(rateLimit) || 60,
          rotateWebhookSecret,
        }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tenant-settings'] }),
  });

  const createUserMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/tenant/users', {
        method: 'POST',
        body: JSON.stringify({
          email: newUserEmail,
          name: newUserName,
          password: newUserPassword,
          role: 'MEMBER',
        }),
      }),
    onSuccess: (res) => {
      if (res.success) {
        setNewUserEmail('');
        setNewUserName('');
        setNewUserPassword('');
        queryClient.invalidateQueries({ queryKey: ['tenant-users'] });
        queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
      }
    },
  });

  const deactivateUserMutation = useMutation({
    mutationFn: (userId: string) =>
      apiRequest(`/api/v1/tenant/users/${userId}/deactivate`, { method: 'PATCH' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenant-users'] });
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    },
  });

  return (
    <div className="p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-neutral-950">Tenant Settings, Users & Audit Log</h1>
        <p className="text-sm text-neutral-500">Manage tenant configuration, members, and compliance logs</p>
      </div>

      {!isAdmin && (
        <div className="flex items-center gap-2 rounded-xl border border-neutral-950/[0.06] bg-white/80 px-3.5 py-2.5 text-xs text-neutral-600 backdrop-blur-xl ring-1 ring-neutral-950/[0.04]">
          <Lock className="h-3.5 w-3.5 shrink-0 text-neutral-500" />
          <span>Read-only view — only a Tenant Admin can update settings, rotate secrets, or manage members.</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <h2 className="text-sm font-semibold text-neutral-950">Tenant Settings</h2>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className={`grid grid-cols-1 gap-4 md:items-end ${isAdmin ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                Timezone
              </label>
              <Select
                disabled={!isAdmin}
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              >
                {POPULAR_TIMEZONES.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                Rate Limit Ceiling (requests / min)
              </label>
              <Input
                type="number"
                min={1}
                disabled={!isAdmin}
                placeholder="60"
                value={rateLimit}
                onChange={(e) => setRateLimit(e.target.value)}
              />
            </div>
            {isAdmin && (
              <div className="flex gap-2">
                <Button onClick={() => setConfirmAction({ type: 'save_settings' })}>
                  Save Settings
                </Button>
                <Button variant="outline" onClick={() => setConfirmAction({ type: 'rotate_secret' })}>
                  Rotate Secret
                </Button>
              </div>
            )}
          </div>
          {settingsRes?.data?.webhookSigningSecret && (
            <div className="rounded-2xl border border-neutral-950/[0.06] bg-neutral-950/[0.025] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-neutral-950/[0.06] text-neutral-800 ring-1 ring-neutral-950/[0.08]">
                    <KeyRound className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-neutral-950">
                      Tenant Signing Secret
                    </p>
                    <p className="text-[11px] text-neutral-500">
                      Shared HMAC-SHA256 secret accepted in{' '}
                      <code className="font-mono text-neutral-700">X-Webhook-Signature</code> across all workflows.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowTenantSecret((prev) => !prev)}
                  >
                    {showTenantSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {showTenantSecret ? 'Hide' : 'View'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard.writeText(settingsRes.data!.webhookSigningSecret);
                      setCopiedSecret(true);
                      setTimeout(() => setCopiedSecret(false), 1500);
                    }}
                  >
                    {copiedSecret ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedSecret ? 'Copied' : 'Copy'}
                  </Button>
                </div>
              </div>
              <div className="rounded-xl border border-neutral-950/[0.06] bg-white/90 px-3 py-2 font-mono text-xs text-neutral-800 break-all">
                {showTenantSecret
                  ? settingsRes.data.webhookSigningSecret
                  : '•••• •••• •••• •••• •••• ••••'}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-semibold text-neutral-950">Tenant Users</h2>
        </CardHeader>
        <CardContent className="space-y-4">
          {isAdmin && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createUserMutation.mutate();
              }}
              className="grid grid-cols-1 gap-3 md:grid-cols-4"
            >
              <Input
                placeholder="Name"
                value={newUserName}
                onChange={(e) => setNewUserName(e.target.value)}
                required
              />
              <Input
                type="email"
                placeholder="Email"
                value={newUserEmail}
                onChange={(e) => setNewUserEmail(e.target.value)}
                required
              />
              <PasswordInput
                placeholder="Password"
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
                required
              />
              <Button type="submit">Add Member</Button>
            </form>
          )}

          <div className="divide-y divide-neutral-950/[0.06]">
            {(usersRes?.data ?? []).map((u) => (
              <div key={u.id} className="flex items-center justify-between py-2.5 text-sm">
                <div>
                  <span className="font-medium text-neutral-950">{u.name}</span>{' '}
                  <span className="text-xs text-neutral-500">({u.email})</span>{' '}
                  <Badge variant="outline">{formatRole(u.role)}</Badge>{' '}
                  {!u.isActive && <Badge variant="danger">Deactivated</Badge>}
                </div>
                {isAdmin && u.isActive && u.role !== 'TENANT_ADMIN' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setConfirmAction({ type: 'deactivate_user', userId: u.id, name: u.name })
                    }
                  >
                    Deactivate
                  </Button>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.type === 'save_settings'
            ? 'Save tenant settings?'
            : confirmAction?.type === 'rotate_secret'
              ? 'Rotate tenant signing secret?'
              : `Deactivate user "${confirmAction?.name ?? ''}"?`
        }
        description={
          confirmAction?.type === 'save_settings'
            ? `Update timezone to ${timezone} and rate limit ceiling to ${rateLimit} requests/min.`
            : confirmAction?.type === 'rotate_secret'
              ? 'Existing webhook callers using the old tenant signing secret will fail signature verification until updated.'
              : 'This user will no longer be able to log in. Any open tasks assigned to them can be reassigned by a tenant admin.'
        }
        confirmLabel={
          confirmAction?.type === 'save_settings'
            ? 'Save Settings'
            : confirmAction?.type === 'rotate_secret'
              ? 'Rotate Secret'
              : 'Deactivate'
        }
        variant={confirmAction?.type === 'save_settings' ? 'default' : 'danger'}
        loading={updateSettingsMutation.isPending || deactivateUserMutation.isPending}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          if (!confirmAction) return;
          if (confirmAction.type === 'save_settings') {
            updateSettingsMutation.mutate(false, { onSettled: () => setConfirmAction(null) });
          } else if (confirmAction.type === 'rotate_secret') {
            updateSettingsMutation.mutate(true, { onSettled: () => setConfirmAction(null) });
          } else {
            deactivateUserMutation.mutate(confirmAction.userId, {
              onSettled: () => setConfirmAction(null),
            });
          }
        }}
      />
    </div>
  );
}
