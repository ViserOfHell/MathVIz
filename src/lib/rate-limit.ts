/**
 * In-memory sliding-window rate limiter for the AI endpoint.
 *
 * State lives in the server process, which is enough to stop a single client
 * from hammering the Claude API. Multi-instance deployments would swap this
 * for a shared store (Redis, Vercel KV, …) behind the same `check` method.
 */

export interface RateLimitOptions {
  /** Maximum number of requests allowed per key within one window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
  /** Injectable clock for tests; defaults to `Date.now`. */
  now?: () => number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Requests left in the current window after this call. */
  remaining: number;
  /** Whole seconds until the oldest request leaves the window. */
  retryAfterSeconds: number;
  limit: number;
}

const MAX_TRACKED_KEYS = 5_000;

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(options: RateLimitOptions) {
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.now = options.now ?? Date.now;
  }

  /** Records a request for `key` if it is within the limit. */
  check(key: string): RateLimitResult {
    const now = this.now();
    const cutoff = now - this.windowMs;

    // Opportunistically drop keys whose requests have all expired so the map
    // cannot grow without bound under many distinct client addresses.
    if (this.hits.size > MAX_TRACKED_KEYS) {
      for (const [storedKey, stamps] of this.hits) {
        if (stamps.length === 0 || stamps[stamps.length - 1] <= cutoff) {
          this.hits.delete(storedKey);
        }
      }
    }

    const recent = (this.hits.get(key) ?? []).filter((stamp) => stamp > cutoff);

    if (recent.length >= this.limit) {
      const oldest = recent[0];
      const waitMs = Math.max(0, oldest + this.windowMs - now);
      this.hits.set(key, recent);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)),
        limit: this.limit,
      };
    }

    recent.push(now);
    this.hits.set(key, recent);
    return {
      allowed: true,
      remaining: Math.max(0, this.limit - recent.length),
      retryAfterSeconds: 0,
      limit: this.limit,
    };
  }

  /** Clears all tracked state (used by tests). */
  reset(): void {
    this.hits.clear();
  }
}

/**
 * Identifies the caller for rate limiting. Behind a proxy (Vercel, nginx,
 * Cloudflare) the forwarding headers are set by the platform; without one a
 * client could spoof them, but the limiter is a cost guard, not auth.
 */
export function getClientKey(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "anonymous";
}
