'use client';

import Link from 'next/link';
import { ArrowLeft, Home } from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import { Button } from '@/components/ui/button';

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export default function NotFoundPage() {
  return (
    <MotionConfig reducedMotion="user">
      <div
        className="relative flex min-h-screen items-center justify-center bg-[#E9ECEB] bg-cover bg-fixed bg-center p-6"
        style={{ backgroundImage: "url('/login-bg.jpg')" }}
      >
        <div
          aria-hidden="true"
          className="bg-grain pointer-events-none fixed inset-0 z-10 opacity-[0.015] mix-blend-multiply"
        />

        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.5, ease: EASE_OUT }}
          className="relative z-20 w-full max-w-lg overflow-hidden rounded-2xl border border-white bg-white/85 shadow-[0_24px_60px_rgba(10,10,10,0.09),inset_0_1px_0_rgba(255,255,255,1)] ring-1 ring-neutral-950/[0.06] backdrop-blur-2xl"
        >
          {/* Top: Unplugged Connection Artwork */}
          <div className="relative h-52 w-full overflow-hidden border-b border-neutral-200/70 bg-neutral-100">
            <img
              src="/not-found-plug.jpg"
              alt="Unplugged connection illustration"
              className="h-full w-full object-cover"
            />
            <span className="absolute left-4 top-4 rounded-full border border-white/80 bg-white/80 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-neutral-900 backdrop-blur-md">
              404 · Disconnected
            </span>
          </div>

          {/* Bottom: Centered Dialog Content */}
          <div className="p-8 text-center space-y-4">
            <h1 className="text-2xl font-bold tracking-tight text-neutral-950">
              This route isn&apos;t connected
            </h1>
            <p className="mx-auto max-w-sm text-sm leading-relaxed text-neutral-600">
              The page you&apos;re looking for may have been moved, deleted, or the link is no
              longer active.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <Link href="/dashboard">
                <Button className="h-10 rounded-[10px] bg-neutral-950 px-5 text-white shadow-[0_2px_10px_rgba(0,0,0,0.12),inset_0_1px_0_rgba(255,255,255,0.16)] hover:bg-neutral-800">
                  <Home className="h-3.5 w-3.5" />
                  Go to Dashboard
                </Button>
              </Link>
              <Link href="/login">
                <Button
                  variant="outline"
                  className="h-10 rounded-[10px] border-neutral-200 bg-white px-5 text-neutral-700 hover:bg-neutral-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Sign in
                </Button>
              </Link>
            </div>
          </div>
        </motion.div>
      </div>
    </MotionConfig>
  );
}
