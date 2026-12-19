'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw, ServerCrash, WifiOff, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

type BannerState = {
  kind: 'offline' | 'network' | 'server';
  message: string;
} | null;

export function ConnectionBanner() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [banner, setBanner] = useState<BannerState>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setBanner({
        kind: 'offline',
        message: "You're offline. Check your internet connection.",
      });
    }

    function handleOffline() {
      setBanner({
        kind: 'offline',
        message: "You're offline. Check your internet connection.",
      });
    }

    function handleOnline() {
      setBanner((curr) => (curr?.kind === 'offline' || curr?.kind === 'network' ? null : curr));
      void queryClient.invalidateQueries();
    }

    function handleApiStatus(e: Event) {
      const detail = (e as CustomEvent<{ ok: boolean; kind?: 'network' | 'server'; message?: string }>).detail;
      if (!detail) return;
      if (detail.ok) {
        setBanner(null);
      } else {
        setBanner({
          kind: detail.kind ?? 'network',
          message:
            detail.message ??
            (detail.kind === 'server'
              ? 'Server error (500). Please try again shortly.'
              : 'Unable to reach the server. Check your connection.'),
        });
      }
    }

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('flowforge:api-status', handleApiStatus);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('flowforge:api-status', handleApiStatus);
    };
  }, [queryClient]);

  if (!banner) return null;

  const isServer = banner.kind === 'server';
  const Icon = isServer ? ServerCrash : WifiOff;

  async function handleRetry() {
    setRetrying(true);
    try {
      await queryClient.invalidateQueries();
      router.refresh();
    } finally {
      setTimeout(() => setRetrying(false), 400);
    }
  }

  return (
    <div className="fixed top-4 left-1/2 z-[90] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2">
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-white bg-white/90 px-4 py-2.5 backdrop-blur-2xl ring-1 ring-neutral-950/[0.08] shadow-[0_14px_40px_rgba(0,0,0,0.12),inset_0_1px_0_0_rgba(255,255,255,0.95)]">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ring-1 ${
              isServer
                ? 'bg-rose-50 text-rose-600 ring-rose-200/80'
                : 'bg-neutral-950/[0.05] text-neutral-800 ring-neutral-950/[0.08]'
            }`}
          >
            <Icon className="h-4 w-4" />
          </div>
          <p className="truncate text-xs font-medium text-neutral-900">{banner.message}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button size="sm" onClick={handleRetry} disabled={retrying}>
            <RefreshCw className={`h-3 w-3 ${retrying ? 'animate-spin' : ''}`} />
            Retry
          </Button>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss"
            className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-950/[0.05] hover:text-neutral-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
