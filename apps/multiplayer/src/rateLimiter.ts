import { API_RATE_LIMITS } from '@parabox/shared';
import type { ClockFn, RateLimitConsumeResult, RateLimiterConfig } from './types.js';

export const DEFAULT_MAX_VIOLATIONS_BEFORE_DISCONNECT = 10 as const;

interface SessionBucket {
  tokens: number;
  lastRefillMs: number;
  violations: number;
}

/**
 * Per-session token-bucket rate limiter enforcing API-03 WS limits
 * (default: 20 msg/s sustained, burst 30).
 */
export class WsTokenBucketRateLimiter {
  private readonly sustainedPerSec: number;
  private readonly burstCapacity: number;
  private readonly maxViolationsBeforeDisconnect: number;
  private readonly clock: ClockFn;
  private readonly buckets = new Map<string, SessionBucket>();

  constructor(config?: RateLimiterConfig) {
    const sustained = config?.sustainedPerSec ?? API_RATE_LIMITS.wsSustainedMessagesPerSec;
    const burst = config?.burstCapacity ?? API_RATE_LIMITS.wsBurstMessages;
    const maxViolations =
      config?.maxViolationsBeforeDisconnect ?? DEFAULT_MAX_VIOLATIONS_BEFORE_DISCONNECT;

    if (!Number.isFinite(sustained) || sustained <= 0) {
      throw new Error('sustainedPerSec must be a positive finite number');
    }
    if (!Number.isFinite(burst) || burst < 1) {
      throw new Error('burstCapacity must be >= 1');
    }
    if (!Number.isInteger(maxViolations) || maxViolations < 1) {
      throw new Error('maxViolationsBeforeDisconnect must be a positive integer');
    }

    this.sustainedPerSec = sustained;
    this.burstCapacity = burst;
    this.maxViolationsBeforeDisconnect = maxViolations;
    this.clock = config?.clock ?? (() => Date.now());
  }

  consume(sessionId: string, cost = 1): RateLimitConsumeResult {
    const now = this.clock();
    let bucket = this.buckets.get(sessionId);

    if (!bucket) {
      bucket = {
        tokens: this.burstCapacity,
        lastRefillMs: now,
        violations: 0,
      };
      this.buckets.set(sessionId, bucket);
    } else {
      const elapsedSec = Math.max(0, (now - bucket.lastRefillMs) / 1_000);
      if (elapsedSec > 0) {
        bucket.tokens = Math.min(this.burstCapacity, bucket.tokens + elapsedSec * this.sustainedPerSec);
        bucket.lastRefillMs = now;
      }
    }

    if (bucket.tokens >= cost) {
      bucket.tokens -= cost;
      if (bucket.violations > 0) {
        bucket.violations = Math.max(0, bucket.violations - 1);
      }
      return {
        allowed: true,
        violations: bucket.violations,
        shouldDisconnect: false,
        remainingTokens: bucket.tokens,
      };
    }

    bucket.violations += 1;
    return {
      allowed: false,
      violations: bucket.violations,
      shouldDisconnect: bucket.violations >= this.maxViolationsBeforeDisconnect,
      remainingTokens: bucket.tokens,
    };
  }

  remove(sessionId: string): void {
    this.buckets.delete(sessionId);
  }

  clear(): void {
    this.buckets.clear();
  }
}
