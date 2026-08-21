interface LimitState {
  count: number;
  resetAt: number;
}

const ipState = new Map<string, LimitState>();
let requestCounter = 0;

function pruneExpired(now: number): void {
  requestCounter += 1;
  // Periodic cleanup so unique one-off IPs do not accumulate indefinitely.
  if (requestCounter % 100 !== 0) return;
  for (const [ip, state] of ipState.entries()) {
    if (state.resetAt <= now) {
      ipState.delete(ip);
    }
  }
}

export interface RateLimitResult {
  ok: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
}

/**
 * Best-effort in-memory limiter for serverless instances. This is not global
 * across all instances; use Redis/Upstash in production when strict global
 * enforcement is required.
 */
export function checkRateLimit(ip: string, maxRequests: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  pruneExpired(now);
  const current = ipState.get(ip);

  if (!current || current.resetAt <= now) {
    const resetAt = now + windowMs;
    ipState.set(ip, { count: 1, resetAt });
    return { ok: true, limit: maxRequests, remaining: Math.max(maxRequests - 1, 0), resetAt };
  }

  if (current.count >= maxRequests) {
    return { ok: false, limit: maxRequests, remaining: 0, resetAt: current.resetAt };
  }

  current.count += 1;
  ipState.set(ip, current);
  return {
    ok: true,
    limit: maxRequests,
    remaining: Math.max(maxRequests - current.count, 0),
    resetAt: current.resetAt,
  };
}
