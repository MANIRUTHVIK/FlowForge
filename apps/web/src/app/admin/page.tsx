'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CheckCircle2, LogOut, PauseCircle, Plus, Search, Trash2 } from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { apiRequest, clearAuthSession, getStoredUser } from '@/lib/api-client';

interface TenantRow {
  id: string;
  name: string;
  slug: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: string;
}

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

function slugifyName(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
}

export default function SuperAdminPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [createdBanner, setCreatedBanner] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'SUSPENDED'>('ALL');
  const [confirmState, setConfirmState] = useState<{
    type: 'delete' | 'suspend' | 'activate';
    tenant: TenantRow;
  } | null>(null);

  useEffect(() => {
    const user = getStoredUser();
    if (!user || user.kind !== 'super_admin') {
      router.replace('/login');
    }
  }, [router]);

  const { data: tenantsRes, isLoading } = useQuery({
    queryKey: ['admin-tenants'],
    queryFn: () => apiRequest<TenantRow[]>('/api/v1/admin/tenants'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/admin/tenants', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim(),
          adminName: adminName.trim(),
          adminEmail: adminEmail.trim(),
          adminPassword,
        }),
      }),
    onSuccess: (res) => {
      if (res.success) {
        const createdName = name.trim();
        setName('');
        setSlug('');
        setSlugTouched(false);
        setAdminName('');
        setAdminEmail('');
        setAdminPassword('');
        setCreatedBanner(`Provisioned "${createdName}" successfully.`);
        setTimeout(() => setCreatedBanner(null), 4000);
        queryClient.invalidateQueries({ queryKey: ['admin-tenants'] });
      }
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'suspend' | 'activate' }) =>
      apiRequest(`/api/v1/admin/tenants/${id}/${action}`, { method: 'PATCH' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-tenants'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/v1/admin/tenants/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-tenants'] }),
  });

  const allTenants = tenantsRes?.data ?? [];
  const activeCount = allTenants.filter((t) => t.status === 'ACTIVE').length;
  const suspendedCount = allTenants.filter((t) => t.status === 'SUSPENDED').length;

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allTenants.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) || t.slug.toLowerCase().includes(q);
    });
  }, [allTenants, searchQuery, statusFilter]);

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="relative min-h-screen bg-[#E9ECEB] bg-cover bg-fixed bg-center"
        style={{ backgroundImage: "url('/login-bg.jpg')" }}
      >
        {/* SVG Film-Grain Noise */}
        <div
          aria-hidden="true"
          className="bg-grain pointer-events-none fixed inset-0 z-30 opacity-[0.015] mix-blend-multiply"
        />

        <div className="relative z-10 min-h-screen">
          {/* Top Navigation Bar */}
          <header className="sticky top-0 z-20 border-b border-white/80 bg-white/80 backdrop-blur-2xl shadow-[0_1px_0_rgba(10,10,10,0.05)]">
            <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-950 text-white shadow-[0_2px_8px_rgba(0,0,0,0.16),inset_0_1px_0_rgba(255,255,255,0.2)]">
                  <svg viewBox="0 0 24 24" fill="none" className="h-4.5 w-4.5" aria-hidden="true">
                    <circle cx="6" cy="6" r="2.5" stroke="currentColor" strokeWidth="1.8" />
                    <circle cx="18" cy="8" r="2.5" stroke="currentColor" strokeWidth="1.8" />
                    <circle cx="12" cy="18" r="2.5" stroke="currentColor" strokeWidth="1.8" />
                    <path
                      d="M8.2 7.2L15.6 7.8M7.3 8.1L10.8 15.8M16.7 10.1L13.3 15.8"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold tracking-tight text-neutral-950">
                      FlowForge
                    </span>
                    <span className="rounded-full border border-neutral-200 bg-neutral-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                      Platform Admin
                    </span>
                  </div>
                  <p className="text-xs text-neutral-600">
                    Provision, suspend, and manage customer organizations
                  </p>
                </div>
              </div>

              <Button
                variant="outline"
                size="sm"
                className="rounded-[10px] border-neutral-200 bg-white/90 text-neutral-700 hover:bg-neutral-100"
                onClick={() => {
                  clearAuthSession();
                  router.push('/login');
                }}
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </Button>
            </div>
          </header>

          <main className="mx-auto max-w-6xl space-y-6 px-6 py-7">
            {/* KPI Summary Row */}
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: EASE_OUT }}
              className="grid grid-cols-1 gap-4 sm:grid-cols-3"
            >
              <div className="flex items-center justify-between rounded-2xl border border-white bg-white/85 px-5 py-4 shadow-[0_12px_36px_rgba(10,10,10,0.07),inset_0_1px_0_rgba(255,255,255,1)] ring-1 ring-neutral-950/[0.06] backdrop-blur-2xl transition-all hover:bg-white/95">
                <div>
                  <p className="text-xs font-medium text-neutral-600">Total Organizations</p>
                  <p className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-neutral-950">
                    {isLoading ? '—' : allTenants.length}
                  </p>
                </div>
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-neutral-950/[0.06] text-neutral-800">
                  <Building2 className="h-4 w-4" />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-white bg-white/85 px-5 py-4 shadow-[0_12px_36px_rgba(10,10,10,0.07),inset_0_1px_0_rgba(255,255,255,1)] ring-1 ring-neutral-950/[0.06] backdrop-blur-2xl transition-all hover:bg-white/95">
                <div>
                  <p className="text-xs font-medium text-neutral-600">Active</p>
                  <p className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-emerald-700">
                    {isLoading ? '—' : activeCount}
                  </p>
                </div>
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-white bg-white/85 px-5 py-4 shadow-[0_12px_36px_rgba(10,10,10,0.07),inset_0_1px_0_rgba(255,255,255,1)] ring-1 ring-neutral-950/[0.06] backdrop-blur-2xl transition-all hover:bg-white/95">
                <div>
                  <p className="text-xs font-medium text-neutral-600">Suspended</p>
                  <p className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-rose-600">
                    {isLoading ? '—' : suspendedCount}
                  </p>
                </div>
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
                  <PauseCircle className="h-4 w-4" />
                </div>
              </div>
            </motion.div>

            {/* Main 2-Column Workspace */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              {/* Left: Provision New Tenant */}
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.06, ease: EASE_OUT }}
                className="rounded-2xl border border-white bg-white/85 p-6 shadow-[0_16px_44px_rgba(10,10,10,0.08),inset_0_1px_0_rgba(255,255,255,1)] ring-1 ring-neutral-950/[0.06] backdrop-blur-2xl lg:sticky lg:top-20 lg:col-span-5"
              >
                <div className="mb-4">
                  <h2 className="text-sm font-semibold text-neutral-950">Provision Organization</h2>
                  <p className="mt-0.5 text-xs text-neutral-600">
                    Create a new isolated tenant workspace and its initial admin
                  </p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setCreatedBanner(null);
                    createMutation.mutate();
                  }}
                  className="space-y-3.5"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                    Workspace Details
                  </p>

                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-neutral-700">
                      Organization Name
                    </label>
                    <Input
                      placeholder="e.g. Stark Industries"
                      value={name}
                      onChange={(e) => {
                        const val = e.target.value;
                        setName(val);
                        if (!slugTouched) setSlug(slugifyName(val));
                      }}
                      className="h-9 rounded-[10px] border-neutral-200 bg-white"
                      required
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-neutral-700">
                      Workspace Slug
                    </label>
                    <Input
                      placeholder="e.g. stark-industries"
                      value={slug}
                      onChange={(e) => {
                        setSlugTouched(true);
                        setSlug(e.target.value);
                      }}
                      className="h-9 rounded-[10px] border-neutral-200 bg-white font-mono text-xs"
                      required
                    />
                  </div>

                  <div className="border-t border-neutral-200/80 pt-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Initial Admin
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-neutral-700">
                        Admin Name
                      </label>
                      <Input
                        placeholder="Full name"
                        value={adminName}
                        onChange={(e) => setAdminName(e.target.value)}
                        className="h-9 rounded-[10px] border-neutral-200 bg-white"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-neutral-700">
                        Admin Email
                      </label>
                      <Input
                        type="email"
                        placeholder="admin@company.com"
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        className="h-9 rounded-[10px] border-neutral-200 bg-white"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-neutral-700">
                      Admin Password
                    </label>
                    <PasswordInput
                      placeholder="Create a strong password"
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      className="h-9 rounded-[10px] border-neutral-200 bg-white"
                      required
                    />
                  </div>

                  {createMutation.data && !createMutation.data.success && (
                    <div className="rounded-[10px] border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                      {createMutation.data.message ?? createMutation.data.error}
                    </div>
                  )}

                  {createdBanner && (
                    <div className="rounded-[10px] border border-emerald-200/80 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-800">
                      {createdBanner}
                    </div>
                  )}

                  <Button
                    type="submit"
                    disabled={createMutation.isPending}
                    className="h-10 w-full rounded-[10px] bg-neutral-950 text-white shadow-[0_2px_10px_rgba(0,0,0,0.12),inset_0_1px_0_rgba(255,255,255,0.16)] hover:bg-neutral-800"
                  >
                    <Plus className="h-4 w-4" />
                    {createMutation.isPending ? 'Provisioning...' : 'Create Organization'}
                  </Button>
                </form>
              </motion.div>

              {/* Right: Organizations Directory */}
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.12, ease: EASE_OUT }}
                className="flex min-h-[420px] flex-col overflow-hidden rounded-2xl border border-white bg-white/85 shadow-[0_16px_44px_rgba(10,10,10,0.08),inset_0_1px_0_rgba(255,255,255,1)] ring-1 ring-neutral-950/[0.06] backdrop-blur-2xl lg:col-span-7 lg:max-h-[calc(100vh-14.5rem)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200/70 px-6 py-4">
                  <h2 className="text-sm font-semibold text-neutral-950">Organizations</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-44">
                      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-neutral-400" />
                      <Input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search name or slug..."
                        className="h-8 rounded-lg border-neutral-200 bg-white pl-8 text-xs"
                      />
                    </div>
                    <div className="inline-flex rounded-[10px] border border-neutral-200 bg-neutral-100 p-1 text-xs font-medium">
                      {(
                        [
                          { key: 'ALL', label: `All (${allTenants.length})` },
                          { key: 'ACTIVE', label: `Active (${activeCount})` },
                          { key: 'SUSPENDED', label: `Suspended (${suspendedCount})` },
                        ] as const
                      ).map((tab) => {
                        const isSelected = statusFilter === tab.key;
                        return (
                          <button
                            key={tab.key}
                            type="button"
                            onClick={() => setStatusFilter(tab.key)}
                            className={`rounded-lg px-3 py-1 transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-neutral-950 text-white shadow-xs'
                                : 'text-neutral-600 hover:bg-white/60 hover:text-neutral-950'
                            }`}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="flex-1 divide-y divide-neutral-200/60 overflow-y-auto">
                  {isLoading && (
                    <div className="space-y-3 p-6">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-12 animate-pulse rounded-xl bg-neutral-200/60" />
                      ))}
                    </div>
                  )}

                  {!isLoading && filteredTenants.length === 0 && (
                    <div className="flex flex-col items-center justify-center gap-2 p-12 text-center">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-neutral-100 text-neutral-400">
                        <Building2 className="h-5 w-5" />
                      </div>
                      <p className="text-sm font-medium text-neutral-700">
                        No matching organizations
                      </p>
                      {(searchQuery || statusFilter !== 'ALL') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setSearchQuery('');
                            setStatusFilter('ALL');
                          }}
                        >
                          Reset filters
                        </Button>
                      )}
                    </div>
                  )}

                  {filteredTenants.map((t) => (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 transition-colors hover:bg-white/60"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-neutral-950/[0.06] bg-neutral-950/[0.03] text-xs font-semibold text-neutral-700">
                          {getInitials(t.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-semibold text-neutral-900">
                              {t.name}
                            </p>
                            <Badge variant={t.status === 'ACTIVE' ? 'success' : 'danger'}>
                              {t.status}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs tabular-nums text-neutral-600">
                            <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[11px] text-neutral-800">
                              {t.slug}
                            </code>{' '}
                            · Created {new Date(t.createdAt).toLocaleDateString()}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {t.status === 'ACTIVE' ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="rounded-lg border-neutral-200 bg-white text-neutral-700 transition-colors hover:border-neutral-950 hover:bg-neutral-950 hover:text-white"
                            onClick={() => setConfirmState({ type: 'suspend', tenant: t })}
                          >
                            Suspend
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="rounded-lg border-emerald-200 bg-emerald-50 text-emerald-700 transition-colors hover:bg-emerald-100"
                            onClick={() => setConfirmState({ type: 'activate', tenant: t })}
                          >
                            Activate
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Delete ${t.name}`}
                          className="h-8 w-8 rounded-lg p-0 text-neutral-400 hover:bg-rose-50 hover:text-rose-600"
                          onClick={() => setConfirmState({ type: 'delete', tenant: t })}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            </div>
          </main>

          <ConfirmDialog
            open={confirmState !== null}
            title={
              confirmState?.type === 'delete'
                ? `Delete tenant "${confirmState.tenant.name}"?`
                : confirmState?.type === 'suspend'
                  ? `Suspend tenant "${confirmState.tenant.name}"?`
                  : `Activate tenant "${confirmState?.tenant.name ?? ''}"?`
            }
            description={
              confirmState?.type === 'delete'
                ? 'This will permanently delete the tenant and all its users, workflows, runs, tasks, and audit logs. This action cannot be undone.'
                : confirmState?.type === 'suspend'
                  ? 'Suspended tenants are immediately blocked from API access and inbound webhook triggers.'
                  : 'This will restore API access and inbound webhook triggers for this tenant.'
            }
            confirmLabel={
              confirmState?.type === 'delete'
                ? 'Delete Tenant'
                : confirmState?.type === 'suspend'
                  ? 'Suspend'
                  : 'Activate'
            }
            variant={confirmState?.type === 'activate' ? 'default' : 'danger'}
            loading={deleteMutation.isPending || toggleMutation.isPending}
            onCancel={() => setConfirmState(null)}
            onConfirm={() => {
              if (!confirmState) return;
              if (confirmState.type === 'delete') {
                deleteMutation.mutate(confirmState.tenant.id, {
                  onSettled: () => setConfirmState(null),
                });
              } else {
                toggleMutation.mutate(
                  { id: confirmState.tenant.id, action: confirmState.type },
                  { onSettled: () => setConfirmState(null) },
                );
              }
            }}
          />
        </div>
      </div>
    </MotionConfig>
  );
}
