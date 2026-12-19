'use client';

import { useState, type ReactNode } from 'react';
import { Check, Copy, Monitor } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function MobileDesktopGate({ children }: { children: ReactNode }) {
  const [bypassed, setBypassed] = useState(false);
  const [copied, setCopied] = useState(false);

  if (bypassed) {
    return <>{children}</>;
  }

  return (
    <>
      <div className="hidden md:block">{children}</div>

      <div
        className="relative flex min-h-screen flex-col items-center justify-center bg-[#E9ECEB] bg-cover bg-center p-5 md:hidden"
        style={{ backgroundImage: "url('/login-bg.jpg')" }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 bg-[#FAFCFC]/55"
        />
        <div
          aria-hidden="true"
          className="bg-grain pointer-events-none fixed inset-0 z-10 opacity-[0.015] mix-blend-multiply"
        />

        <div className="relative z-20 w-full max-w-sm rounded-3xl border border-white bg-white/85 p-6 text-center backdrop-blur-2xl ring-1 ring-neutral-950/[0.06] shadow-[0_20px_50px_rgba(0,0,0,0.08),inset_0_1px_0_0_rgba(255,255,255,0.95)] space-y-5">
          <div className="flex items-center justify-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-neutral-950 text-white shadow-xs">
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
            <span className="text-sm font-bold tracking-tight text-neutral-950">FlowForge</span>
          </div>

          <div className="overflow-hidden rounded-2xl border border-neutral-950/[0.06] bg-[#F2F1EE]">
            <img
              src="/mobile-desktop.jpg"
              alt="FlowForge works best on a desktop browser"
              className="h-44 w-full object-cover"
            />
          </div>

          <div className="space-y-2">
            <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-neutral-950/[0.08] bg-neutral-950/[0.04] px-2.5 py-1 text-[11px] font-medium text-neutral-700">
              <Monitor className="h-3 w-3" />
              Desktop Recommended
            </div>
            <h1 className="text-lg font-bold tracking-tight text-neutral-950">
              Open FlowForge on Desktop
            </h1>
            <p className="text-xs leading-relaxed text-neutral-600">
              The visual workflow canvas, node inspector, and live execution tools are designed for
              larger screens. Open this workspace on a laptop or desktop browser.
            </p>
          </div>

          <div className="space-y-2.5 pt-1">
            <Button
              type="button"
              className="w-full"
              onClick={() => {
                navigator.clipboard.writeText(window.location.href);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
            >
              {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Workspace Link Copied' : 'Copy Workspace Link'}
            </Button>

            <button
              type="button"
              onClick={() => setBypassed(true)}
              className="w-full py-1.5 text-[11px] font-medium text-neutral-500 hover:text-neutral-900 cursor-pointer"
            >
              Continue on mobile anyway
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
