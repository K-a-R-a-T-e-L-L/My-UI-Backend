import { Injectable } from '@nestjs/common';

type Bucket = {
  count: number;
  resetAt: number;
};

@Injectable()
export class RateLimitService {
  private readonly buckets = new Map<string, Bucket>();

  consume(key: string, limit: number, windowSec: number) {
    const now = Date.now();
    const windowMs = windowSec * 1000;
    const current = this.buckets.get(key);

    if (!current || current.resetAt <= now) {
      const next: Bucket = {
        count: 1,
        resetAt: now + windowMs,
      };
      this.buckets.set(key, next);
      return {
        allowed: true,
        remaining: Math.max(0, limit - 1),
        retryAfterSec: 0,
      };
    }

    if (current.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
      };
    }

    current.count += 1;
    this.buckets.set(key, current);
    return {
      allowed: true,
      remaining: Math.max(0, limit - current.count),
      retryAfterSec: 0,
    };
  }
}
