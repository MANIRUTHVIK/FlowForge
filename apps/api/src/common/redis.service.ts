import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client: Redis | null = null;
  private readonly memoryCounters = new Map<string, { count: number; resetAt: number }>();

  constructor() {
    const url = process.env.REDIS_URL;
    if (url && !url.includes('CHANGE_ME')) {
      const useTls = url.startsWith('rediss://') || url.includes('.upstash.io');
      this.client = new Redis(url, {
        maxRetriesPerRequest: 2,
        enableOfflineQueue: false,
        tls: useTls ? {} : undefined,
      });
      this.client.on('error', () => {
        // Non-fatal: Redis is a cache/rate-limit optimization
      });
    }
  }

  /**
   * Per-tenant 60-second sliding/fixed window rate limiter.
   * Falls back to in-memory counter if Redis is unavailable.
   */
  async checkRateLimit(
    tenantId: string,
    ceiling: number,
  ): Promise<{ allowed: boolean; remaining: number }> {
    const windowKey = `tenant:${tenantId}:ratelimit:${Math.floor(Date.now() / 60000)}`;

    if (this.client && this.client.status === 'ready') {
      try {
        const count = await this.client.incr(windowKey);
        if (count === 1) {
          await this.client.expire(windowKey, 65);
        }
        return {
          allowed: count <= ceiling,
          remaining: Math.max(0, ceiling - count),
        };
      } catch {
        // Fall through to in-memory
      }
    }

    const now = Date.now();
    const existing = this.memoryCounters.get(windowKey);
    if (!existing || existing.resetAt < now) {
      this.memoryCounters.set(windowKey, { count: 1, resetAt: now + 60000 });
      return { allowed: true, remaining: Math.max(0, ceiling - 1) };
    }
    existing.count += 1;
    return {
      allowed: existing.count <= ceiling,
      remaining: Math.max(0, ceiling - existing.count),
    };
  }

  async onModuleDestroy() {
    if (this.client) {
      await this.client.quit().catch(() => undefined);
    }
  }
}
