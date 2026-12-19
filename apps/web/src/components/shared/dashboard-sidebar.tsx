'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bell,
  ChevronRight,
  History,
  Inbox,
  Layers,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Waypoints,
  X,
} from 'lucide-react';
import { apiRequest, clearAuthSession, getStoredUser } from '@/lib/api-client';
import { cn, formatRole } from '@/lib/utils';

interface NotificationRow {
  id: string;
  title: string;
  message: string;
  link: string;
  isRead: boolean;
  createdAt: string;
}

const NAV_GROUPS = [
  {
    title: 'Automation',
    items: [
      { href: '/dashboard', label: 'Workflows', icon: Waypoints },
      { href: '/dashboard/task-types', label: 'Task Types', icon: Layers },
      { href: '/dashboard/tasks', label: 'Task Inbox', icon: Inbox },
    ],
  },
  {
    title: 'Observability',
    items: [
      { href: '/dashboard/runs', label: 'Run History', icon: History },
      { href: '/dashboard/metrics', label: 'Metrics', icon: BarChart3 },
      { href: '/dashboard/audit-logs', label: 'Audit Logs', icon: ShieldCheck },
    ],
  },
  {
    title: 'Workspace',
    items: [{ href: '/dashboard/settings', label: 'Tenant Settings', icon: Settings }],
  },
];

export function DashboardSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = getStoredUser();
  const [mobileOpen, setMobileOpen] = useState(false);

  const { data: notifRes } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiRequest<NotificationRow[]>('/api/v1/notifications'),
    refetchInterval: 15_000,
  });

  const unreadCount = (notifRes?.data ?? []).filter((n) => !n.isRead).length;

  const initials = (user?.name ?? 'U')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  function handleLogout() {
    clearAuthSession();
    queryClient.clear();
    router.push('/login');
  }

  const sidebarContent = (
    <aside className="flex h-full w-64 shrink-0 flex-col overflow-hidden rounded-2xl border border-white bg-white/88 backdrop-blur-2xl ring-1 ring-neutral-950/[0.06] shadow-[0_12px_40px_rgba(0,0,0,0.08),inset_0_1px_0_0_rgba(255,255,255,0.9)]">
      {/* Brand + Workspace Header */}
      <div className="p-3.5 pb-2">
        <div className="flex items-center justify-between rounded-xl border border-neutral-950/[0.05] bg-neutral-950/[0.03] px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-neutral-950 text-white shadow-[0_2px_8px_rgba(0,0,0,0.18),inset_0_1px_0_rgba(255,255,255,0.2)]">
              <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" aria-hidden="true">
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
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-tight text-neutral-950">
                FlowForge
              </p>
              <div className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <p className="truncate text-[11px] font-medium text-neutral-500">
                  {user?.tenantName ?? 'Workspace'}
                </p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-950/[0.06] hover:text-neutral-700 md:hidden cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Grouped Navigation */}
      <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-2">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="space-y-1">
            <p className="px-3 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
              {group.title}
            </p>
            {group.items.map((item) => {
              const active =
                item.href === '/dashboard'
                  ? pathname === '/dashboard' || pathname.startsWith('/dashboard/workflows')
                  : pathname.startsWith(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    'group flex items-center justify-between rounded-xl px-3 py-2 text-[13px] font-medium transition-all duration-150',
                    active
                      ? 'bg-neutral-950 text-white shadow-[0_4px_12px_rgba(0,0,0,0.14)]'
                      : 'text-neutral-600 hover:bg-neutral-950/[0.05] hover:text-neutral-950',
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={cn(
                        'h-4 w-4 transition-transform duration-150 group-hover:scale-105',
                        active ? 'text-white' : 'text-neutral-500 group-hover:text-neutral-950',
                      )}
                    />
                    {item.label}
                  </span>
                  {item.href === '/dashboard/tasks' && unreadCount > 0 ? (
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold',
                        active
                          ? 'bg-amber-400/20 text-amber-200 ring-1 ring-amber-400/30'
                          : 'border border-amber-200 bg-amber-50 text-amber-800',
                      )}
                    >
                      <Bell className="h-2.5 w-2.5" />
                      {unreadCount}
                    </span>
                  ) : (
                    active && <ChevronRight className="h-3.5 w-3.5 text-white/60" />
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom User Card */}
      <div className="p-3 pt-2">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-neutral-950/[0.06] bg-neutral-950/[0.03] p-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-neutral-950 text-xs font-semibold text-white">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-neutral-950">{user?.name}</p>
              <p className="truncate text-[10px] font-medium text-neutral-500">
                {formatRole(user?.role)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            aria-label="Sign out"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-950/[0.07] hover:text-neutral-950 cursor-pointer transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Mobile Hamburger Trigger */}
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        aria-label="Open navigation"
        className="fixed top-3 left-3 z-40 inline-flex items-center gap-1.5 rounded-xl border border-white bg-white/90 px-3 py-2 text-xs font-semibold text-neutral-950 backdrop-blur-2xl ring-1 ring-neutral-950/[0.08] shadow-lg md:hidden cursor-pointer"
      >
        <Menu className="h-4 w-4" />
        Menu
      </button>

      {/* Desktop Floating Rail */}
      <div className="hidden md:flex my-3 ml-3 h-[calc(100vh-1.5rem)] shrink-0">
        {sidebarContent}
      </div>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-neutral-950/35 backdrop-blur-xs p-3 md:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <div className="h-full" onClick={(e) => e.stopPropagation()}>
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}
