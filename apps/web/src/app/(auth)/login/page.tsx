'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, CheckSquare, GitFork, Loader2, Webhook } from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { apiRequest, getStoredUser, setAuthSession, type StoredUser } from '@/lib/api-client';

function FlowForgeMark() {
  return (
    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-950 text-white shadow-[0_2px_10px_rgba(0,0,0,0.16),inset_0_1px_0_rgba(255,255,255,0.2)]">
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden="true">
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
  );
}

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

const PILLARS = [
  {
    icon: Webhook,
    title: 'Event Triggers',
    description: 'Start workflows instantly from any inbound business event.',
  },
  {
    icon: GitFork,
    title: 'Smart Routing',
    description: 'Branch execution automatically with multi-rule conditions.',
  },
  {
    icon: CheckSquare,
    title: 'Human Approvals',
    description: 'Pause for team sign-off and resume right where you left off.',
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const existing = getStoredUser();
    if (existing) {
      router.replace(existing.kind === 'super_admin' ? '/admin' : '/dashboard');
    }
  }, [router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await apiRequest<{ token: string; user: StoredUser }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });

      if (!res.success || !res.data) {
        setError(res.message ?? res.error ?? 'Invalid email or password');
        return;
      }

      setAuthSession(res.data.token, res.data.user);
      router.push(res.data.user.kind === 'super_admin' ? '/admin' : '/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach server');
    } finally {
      setLoading(false);
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="grid min-h-screen grid-cols-1 bg-[#EAECEB] bg-cover bg-center lg:grid-cols-5"
        style={{ backgroundImage: "url('/login-bg.jpg')" }}
      >
        {/* Left 60%: Textured Backdrop + 3 Glass Pillar Cards */}
        <div className="relative hidden flex-col justify-center gap-10 p-12 lg:col-span-3 lg:flex">

          {/* Top-left Logo */}
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: EASE_OUT }}
            className="relative z-10 flex items-center gap-2.5"
          >
            <FlowForgeMark />
            <span className="text-xl font-bold tracking-tight text-slate-950">
              FlowForge
            </span>
          </motion.div>

          {/* Center-left Hero */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.08, ease: EASE_OUT }}
            className="relative z-10 max-w-xl space-y-5"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-300/70 bg-white/75 px-3 py-1 text-[11px] font-semibold tracking-wider text-slate-700 backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
              WORKFLOW AUTOMATION PLATFORM
            </div>

            <h2 className="text-[44px] font-extrabold leading-[1.08] tracking-[-0.03em] text-slate-950">
              Work that moves at{' '}
              <span className="relative inline-block">
                the speed
                <svg
                  viewBox="0 0 180 12"
                  fill="none"
                  className="absolute -bottom-1.5 left-0 w-full text-slate-900/25"
                  aria-hidden="true"
                >
                  <path
                    d="M2 9C48 2.5 128 2.5 178 8.5"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                </svg>
              </span>{' '}
              of your team.
            </h2>

            <p className="max-w-md text-[15px] font-medium leading-relaxed text-slate-900/85">
              Build reliable multi-step workflows, connect external systems, and bring people in
              only when decisions matter.
            </p>
          </motion.div>

          {/* Bottom-left 3-Column Glassmorphic Feature Cards */}
          <div className="relative z-10 grid max-w-2xl grid-cols-3 gap-3.5">
            {PILLARS.map((item, idx) => {
              const Icon = item.icon;
              return (
                <motion.div
                  key={item.title}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: 0.18 + idx * 0.07, ease: EASE_OUT }}
                  whileHover={{ y: -2 }}
                  className="rounded-[10px] border border-white/80 bg-white/65 p-4 shadow-[0_4px_20px_rgba(15,23,42,0.04),inset_0_1px_0_rgba(255,255,255,0.9)] ring-1 ring-slate-900/5 backdrop-blur-xl"
                >
                  <div className="mb-2.5 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900/5 text-slate-800">
                    <Icon className="h-4 w-4" />
                  </div>
                  <p className="text-xs font-semibold text-slate-900">{item.title}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    {item.description}
                  </p>
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* Right 40%: Frosted Glass Sign-In Card */}
        <div className="flex flex-col items-center justify-center bg-white/35 px-8 py-12 backdrop-blur-xs lg:col-span-2">
          <motion.div
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.45, ease: EASE_OUT }}
            className="w-full max-w-sm rounded-2xl border border-white/90 bg-white/75 p-7 shadow-[0_20px_50px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] ring-1 ring-slate-900/5 backdrop-blur-2xl space-y-6"
          >
            <div className="flex items-center gap-2.5 lg:hidden">
              <FlowForgeMark />
              <span className="text-xl font-bold tracking-tight text-slate-950">FlowForge</span>
            </div>

            <div className="space-y-1.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-950">Welcome back</h1>
              <p className="text-sm text-slate-500">Sign in to your FlowForge workspace</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="login-email" className="block text-xs font-medium text-slate-700">
                  Email
                </label>
                <Input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="name@company.com"
                  autoComplete="email"
                  autoFocus
                  disabled={loading}
                  className="h-10 rounded-[10px] border-slate-200 bg-white text-sm text-slate-900 shadow-2xs transition-colors placeholder:text-slate-400 hover:border-slate-300 focus:border-slate-900 focus:ring-slate-900/10"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Password
                  </label>
                  {capsLockOn && (
                    <span className="text-[11px] font-medium text-amber-600">
                      Caps Lock is on
                    </span>
                  )}
                </div>
                <PasswordInput
                  id="login-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  onKeyUp={(e) => setCapsLockOn(e.getModifierState('CapsLock'))}
                  onBlur={() => setCapsLockOn(false)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  disabled={loading}
                  className="h-10 rounded-[10px] border-slate-200 bg-white text-sm text-slate-900 shadow-2xs transition-colors placeholder:text-slate-400 hover:border-slate-300 focus:border-slate-900 focus:ring-slate-900/10"
                  required
                />
              </div>

              {error && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="rounded-[10px] border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                >
                  {error}
                </div>
              )}

              <Button
                type="submit"
                disabled={loading}
                className="group h-10 w-full rounded-[10px] bg-neutral-950 text-sm font-medium text-white shadow-[0_2px_10px_rgba(0,0,0,0.12),inset_0_1px_0_rgba(255,255,255,0.16)] transition-all hover:bg-neutral-800"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <>
                    <span>Sign in</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </>
                )}
              </Button>
            </form>

            <div className="border-t border-slate-200/70 pt-4 text-center text-xs text-slate-400">
              Need access? Contact your workspace administrator.
            </div>
          </motion.div>
        </div>
      </div>
    </MotionConfig>
  );
}
