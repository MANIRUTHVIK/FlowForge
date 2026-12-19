'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardSidebar } from '@/components/shared/dashboard-sidebar';
import { getStoredUser } from '@/lib/api-client';

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const user = getStoredUser();
    if (!user) {
      router.replace('/login');
    } else if (user.kind === 'super_admin') {
      router.replace('/admin');
    } else {
      setReady(true);
    }
  }, [router]);

  if (!ready) {
    return (
      <div
        className="flex min-h-screen items-center justify-center bg-[#E9ECEB] bg-cover bg-center text-sm font-medium text-neutral-600"
        style={{ backgroundImage: "url('/login-bg.jpg')" }}
      >
        Verifying session...
      </div>
    );
  }

  return (
    <div
      className="relative flex h-screen overflow-hidden bg-[#E9ECEB] bg-cover bg-fixed bg-center"
      style={{ backgroundImage: "url('/login-bg.jpg')" }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[#FAFCFC]/55"
      />
      <div
        aria-hidden="true"
        className="bg-grain pointer-events-none fixed inset-0 z-30 opacity-[0.015] mix-blend-multiply"
      />
      <div className="relative z-10 flex h-screen w-full overflow-hidden">
        <DashboardSidebar />
        <main className="h-screen flex-1 overflow-y-auto pt-12 md:pt-0">{children}</main>
      </div>
    </div>
  );
}
