import type { Context } from 'hono';
import { rateLimited } from './errors.js';
import type { ApiEnv, ClockFn, RateLimitRuleConfig } from './types.js';

export interface RateLimitCheck {
  readonly key: string;
  readonly rule: RateLimitRuleConfig;
}

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  readonly resetEpochSeconds: number;
  readonly retryAfterSeconds: number;
}

export class SlidingWindowRateLimiter {
  private readonly clock: ClockFn;
  private readonly buckets = new Map<string, number[]>();
  private readonly maxBuckets: number;
  private operations = 0;

  constructor(options?: { readonly clock?: ClockFn; readonly maxBuckets?: number }) {
    this.clock = options?.clock ?? (() => Date.now());
    this.maxBuckets = options?.maxBuckets ?? 50_000;
  }

  private evaluate(key: string, rule: RateLimitRuleConfig, nowMs: number): {
    timestamps: number[];
    decision: RateLimitDecision;
  } {
    const cutoff = nowMs - rule.windowMs;
    const existing = this.buckets.get(key);
    const active = existing ? existing.filter((ts) => ts > cutoff) : [];

    if (active.length >= rule.limit) {
      const oldest = active[0] ?? nowMs;
      const resetAtMs = oldest + rule.windowMs;
      const retryAfterMs = Math.max(1000, resetAtMs - nowMs);
      return {
        timestamps: active,
        decision: {
          allowed: false,
          limit: rule.limit,
          remaining: 0,
          resetEpochSeconds: Math.ceil(resetAtMs / 1000),
          retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
        },
      };
    }

    const resetAtMs = (active[0] ?? nowMs) + rule.windowMs;
    return {
      timestamps: active,
      decision: {
        allowed: true,
        limit: rule.limit,
        remaining: Math.max(0, rule.limit - (active.length + 1)),
        resetEpochSeconds: Math.ceil(resetAtMs / 1000),
        retryAfterSeconds: 0,
      },
    };
  }

  public check(key: string, rule: RateLimitRuleConfig): RateLimitDecision {
    return this.checkAll([{ key, rule }]);
  }

  /**
   * Atomically evaluates one or more layered limits (e.g., userId + IP).
   * Only records the request timestamp if ALL checks pass, so rejecting on one bucket
   * does not unfairly drain another bucket.
   */
  public checkAll(checks: ReadonlyArray<RateLimitCheck>): RateLimitDecision {
    const nowMs = this.clock();
    const evaluated = checks.map((entry) => ({
      entry,
      ...this.evaluate(entry.key, entry.rule, nowMs),
    }));

    const denied = evaluated.find((e) => !e.decision.allowed);
    if (denied !== undefined) {
      this.buckets.set(denied.entry.key, denied.timestamps);
      return denied.decision;
    }

    let strictest = evaluated[0]!.decision;
    for (const item of evaluated) {
      item.timestamps.push(nowMs);
      this.buckets.set(item.entry.key, item.timestamps);
      if (item.decision.remaining < strictest.remaining) {
        strictest = item.decision;
      }
    }

    this.operations += 1;
    if (this.operations % 1000 === 0 || this.buckets.size > this.maxBuckets) {
      this.prune(nowMs);
    }

    return strictest;
  }

  public prune(nowMs: number = this.clock(), maxWindowMs = 60_000): void {
    const cutoff = nowMs - maxWindowMs;
    for (const [key, timestamps] of this.buckets) {
      const kept = timestamps.filter((ts) => ts > cutoff);
      if (kept.length === 0) {
        this.buckets.delete(key);
      } else if (kept.length !== timestamps.length) {
        this.buckets.set(key, kept);
      }
    }
    while (this.buckets.size > this.maxBuckets) {
      const firstKey = this.buckets.keys().next().value;
      if (firstKey === undefined) break;
      this.buckets.delete(firstKey);
    }
  }

  public reset(): void {
    this.buckets.clear();
  }
}

export function buildRateLimitHeaders(decision: RateLimitDecision): Record<string, string> {
  const headers: Record<string, string> = {
    'RateLimit-Limit': String(decision.limit),
    'RateLimit-Remaining': String(decision.remaining),
    'RateLimit-Reset': String(decision.resetEpochSeconds),
  };
  if (!decision.allowed) {
    headers['Retry-After'] = String(decision.retryAfterSeconds);
  }
  return headers;
}

export function enforceRateLimits(
  c: Context<ApiEnv>,
  limiter: SlidingWindowRateLimiter,
  checks: ReadonlyArray<RateLimitCheck>,
): void {
  const decision = limiter.checkAll(checks);
  const headers = buildRateLimitHeaders(decision);
  for (const [name, value] of Object.entries(headers)) {
    c.header(name, value);
  }
  if (!decision.allowed) {
    throw rateLimited('Rate limit exceeded. Please retry later.', headers, {
      limit: decision.limit,
      retryAfterSeconds: decision.retryAfterSeconds,
    });
  }
}
