'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bell,
  CheckSquare,
  ClipboardList,
  GitBranch,
  History,
  LogOut,
  ScrollText,
  Settings,
  Workflow,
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

export function DashboardSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = getStoredUser();

  const { data: notifRes } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiRequest<NotificationRow[]>('/api/v1/notifications'),
    refetchInterval: 15_000,
  });

  const unreadCount = (notifRes?.data ?? []).filter((n) => !n.isRead).length;

  const navItems = [
    { href: '/dashboard', label: 'Workflows', icon: Workflow },
    { href: '/dashboard/task-types', label: 'Task Types', icon: ClipboardList },
    { href: '/dashboard/tasks', label: 'Task Inbox', icon: CheckSquare },
    { href: '/dashboard/runs', label: 'Run History', icon: History },
    { href: '/dashboard/metrics', label: 'Metrics', icon: BarChart3 },
    { href: '/dashboard/audit-logs', label: 'Audit Logs', icon: ScrollText },
    { href: '/dashboard/settings', label: 'Tenant Settings', icon: Settings },
  ];

  function handleLogout() {
    clearAuthSession();
    queryClient.clear();
    router.push('/login');
  }

  return (
    <aside className="flex h-screen w-64 shrink-0 flex-col border-r border-white bg-white/80 backdrop-blur-2xl ring-1 ring-neutral-950/[0.06] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.9)]">
      <div className="flex items-center gap-2.5 border-b border-neutral-950/[0.06] px-5 py-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-neutral-950 text-white shadow-[0_2px_8px_rgba(0,0,0,0.16),inset_0_1px_0_rgba(255,255,255,0.2)]">
          <GitBranch className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight text-neutral-950">FlowForge</p>
          <p className="truncate text-xs text-neutral-500">
            {user?.tenantName ?? 'Workspace'}
          </p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 p-3">
        {navItems.map((item) => {
          const active =
            item.href === '/dashboard'
              ? pathname === '/dashboard' || pathname.startsWith('/dashboard/workflows')
              : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex items-center justify-between rounded-[10px] px-3 py-2 text-sm font-medium transition-colors',
                active
                  ? 'bg-neutral-950 text-white shadow-xs'
                  : 'text-neutral-600 hover:bg-neutral-950/[0.05] hover:text-neutral-950',
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4" />
                {item.label}
              </span>
              {item.href === '/dashboard/tasks' && unreadCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                  <Bell className="h-3 w-3" />
                  {unreadCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-neutral-950/[0.06] p-4">
        <div className="mb-3">
          <p className="truncate text-sm font-medium text-neutral-950">{user?.name}</p>
          <p className="truncate text-xs text-neutral-500">
            {user?.email} · {formatRole(user?.role)}
          </p>
        </div>
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-neutral-600 hover:bg-neutral-950/[0.05] hover:text-neutral-950 cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>
    </aside>
  );
}
