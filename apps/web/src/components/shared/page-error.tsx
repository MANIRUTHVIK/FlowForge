'use client';

import Link from 'next/link';
import { ArrowLeft, RefreshCw, ServerCrash } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function PageError({
  error,
  reset,
  fullScreen = false,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  fullScreen?: boolean;
}) {
  return (
    <div
      className={
        fullScreen
          ? 'relative flex min-h-screen w-full items-center justify-center bg-[#E9ECEB] bg-cover bg-center p-6'
          : 'flex h-full min-h-[70vh] w-full items-center justify-center p-6'
      }
      style={fullScreen ? { backgroundImage: "url('/login-bg.jpg')" } : undefined}
    >
      {fullScreen && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 bg-[#FAFCFC]/55"
          />
          <div
            aria-hidden="true"
            className="bg-grain pointer-events-none fixed inset-0 z-10 opacity-[0.015] mix-blend-multiply"
          />
        </>
      )}

      <div className="relative z-20 w-full max-w-md rounded-3xl border border-white bg-white/85 p-7 text-center backdrop-blur-2xl ring-1 ring-neutral-950/[0.06] shadow-[0_20px_50px_rgba(0,0,0,0.08),inset_0_1px_0_0_rgba(255,255,255,0.95)] space-y-5">
        <div className="overflow-hidden rounded-2xl border border-neutral-950/[0.06] bg-[#F2F1EE]">
          <img
            src="/server-error-art.jpg"
            alt="Unexpected server interruption"
            className="h-44 w-full object-cover"
          />
        </div>

        <div className="space-y-2">
          <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-neutral-950/[0.08] bg-neutral-950/[0.04] px-2.5 py-1 text-[11px] font-medium text-neutral-700">
            <ServerCrash className="h-3 w-3" />
            Unexpected Error
          </div>
          <h2 className="text-lg font-bold tracking-tight text-neutral-950">
            Something interrupted this view
          </h2>
          <p className="text-xs leading-relaxed text-neutral-600">
            {error.message || 'An unexpected error occurred while rendering this page.'}
          </p>
        </div>

        <div className="flex items-center justify-center gap-2.5 pt-1">
          <Button size="sm" onClick={reset}>
            <RefreshCw className="h-3.5 w-3.5" />
            Try Again
          </Button>
          <Link href="/dashboard">
            <Button size="sm" variant="outline">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Dashboard
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
