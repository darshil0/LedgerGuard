import type { Request, Response, NextFunction } from 'express';

interface RateLimitEntry {
  timestamps: number[];
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  message: string;
  keyFn?: (req: Request) => string;
}

export class SlidingWindowRateLimiter {
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly buckets = new Map<string, RateLimitEntry>();

  constructor(windowMs: number, maxRequests: number) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
  }

  check(key: string, now = Date.now()): {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
  } {
    const cutoff = now - this.windowMs;
    const entry = this.buckets.get(key) ?? { timestamps: [] };
    const active = entry.timestamps.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      this.buckets.set(key, { timestamps: active });
      const oldest = active[0] ?? now;
      const retryAfterMs = Math.max(1000, oldest + this.windowMs - now);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    active.push(now);
    this.buckets.set(key, { timestamps: active });

    // Periodically prune stale buckets and enforce a hard cap to prevent unbounded memory growth
    if (this.buckets.size > 2000) {
      for (const [k, v] of this.buckets.entries()) {
        if (v.timestamps.every((ts) => ts <= cutoff)) {
          this.buckets.delete(k);
        }
      }
      while (this.buckets.size > 10_000) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey === undefined) break;
        this.buckets.delete(oldestKey);
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSeconds: 0,
    };
  }
}

export function extractClientKey(req: Request): string {
  const raw = req.ip || req.socket.remoteAddress || 'unknown';
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
}

export function createRateLimitMiddleware(options: RateLimiterOptions) {
  const limiter = new SlidingWindowRateLimiter(options.windowMs, options.maxRequests);
  const resolveKey = options.keyFn ?? extractClientKey;

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = resolveKey(req);
    const result = limiter.check(key);

    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));

    if (!result.allowed) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      res.status(429).json({ error: options.message });
      return;
    }

    next();
  };
}
