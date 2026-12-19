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
      this.buckets.delete(key);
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
    this.buckets.delete(key);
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

interface BackoffState {
  failures: number;
  blockedUntil: number;
  lastFailureAt: number;
}

export class LoginBackoffTracker {
  private readonly perIp = new Map<string, BackoffState>();
  private globalState: BackoffState = { failures: 0, blockedUntil: 0, lastFailureAt: 0 };
  private readonly ipFreeAttempts: number;
  private readonly globalFreeAttempts: number;
  private readonly baseDelayMs: number;
  private readonly maxIpDelayMs: number;
  private readonly maxGlobalDelayMs: number;
  private readonly resetWindowMs: number;

  constructor(options?: {
    ipFreeAttempts?: number;
    globalFreeAttempts?: number;
    baseDelayMs?: number;
    maxIpDelayMs?: number;
    maxGlobalDelayMs?: number;
    resetWindowMs?: number;
  }) {
    this.ipFreeAttempts = options?.ipFreeAttempts ?? 3;
    this.globalFreeAttempts = options?.globalFreeAttempts ?? 12;
    this.baseDelayMs = options?.baseDelayMs ?? 2_000;
    this.maxIpDelayMs = options?.maxIpDelayMs ?? 15 * 60_000;
    this.maxGlobalDelayMs = options?.maxGlobalDelayMs ?? 5 * 60_000;
    this.resetWindowMs = options?.resetWindowMs ?? 15 * 60_000;
  }

  check(ip: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const ipState = this.perIp.get(ip);
    if (ipState && now - ipState.lastFailureAt > this.resetWindowMs && ipState.blockedUntil <= now) {
      this.perIp.delete(ip);
    }
    const activeIpState = this.perIp.get(ip);
    const ipRemaining = activeIpState ? activeIpState.blockedUntil - now : 0;
    const globalRemaining = this.globalState.blockedUntil - now;
    const maxRemaining = Math.max(ipRemaining, globalRemaining);

    if (maxRemaining > 0) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(maxRemaining / 1000)),
      };
    }

    return { allowed: true, retryAfterSeconds: 0 };
  }

  recordFailure(ip: string, now = Date.now()): void {
    const existingIp = this.perIp.get(ip);
    const ipFailures =
      existingIp && now - existingIp.lastFailureAt <= this.resetWindowMs
        ? existingIp.failures + 1
        : 1;
    let ipBlockedUntil = 0;
    if (ipFailures > this.ipFreeAttempts) {
      const exponent = Math.min(12, ipFailures - this.ipFreeAttempts - 1);
      const delayMs = Math.min(this.maxIpDelayMs, this.baseDelayMs * Math.pow(2, exponent));
      ipBlockedUntil = now + delayMs;
    }
    this.perIp.set(ip, {
      failures: ipFailures,
      blockedUntil: ipBlockedUntil,
      lastFailureAt: now,
    });

    const globalFailures =
      now - this.globalState.lastFailureAt <= this.resetWindowMs
        ? this.globalState.failures + 1
        : 1;
    let globalBlockedUntil = 0;
    if (globalFailures > this.globalFreeAttempts) {
      const exponent = Math.min(10, globalFailures - this.globalFreeAttempts - 1);
      const delayMs = Math.min(this.maxGlobalDelayMs, this.baseDelayMs * Math.pow(2, exponent));
      globalBlockedUntil = now + delayMs;
    }
    this.globalState = {
      failures: globalFailures,
      blockedUntil: globalBlockedUntil,
      lastFailureAt: now,
    };

    if (this.perIp.size > 2000) {
      for (const [key, state] of this.perIp.entries()) {
        if (now - state.lastFailureAt > this.resetWindowMs && state.blockedUntil <= now) {
          this.perIp.delete(key);
        }
      }
      while (this.perIp.size > 10_000) {
        const oldestKey = this.perIp.keys().next().value;
        if (oldestKey === undefined) break;
        this.perIp.delete(oldestKey);
      }
    }
  }

  recordSuccess(ip: string): void {
    this.perIp.delete(ip);
    if (this.globalState.failures > 0) {
      this.globalState = {
        failures: Math.max(0, this.globalState.failures - 1),
        blockedUntil: 0,
        lastFailureAt: this.globalState.lastFailureAt,
      };
    }
  }
}
