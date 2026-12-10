// #24 (security): a small in-memory rate limiter (a sliding window per key). One API process serves the site, so
// memory is enough; a restart forgets the counts, which only ever lets a few more requests through.

export interface Limiter {
  /** Counts one request for `key`; false when the key is over its limit for the window. */
  hit(key: string, at?: number): boolean;
  /** Seconds until `key` may try again (0 when it may now). */
  retryAfter(key: string, at?: number): number;
}

export function createLimiter(max: number, windowMs: number, maxKeys = 50_000): Limiter {
  const seen = new Map<string, number[]>();
  const recent = (key: string, at: number) => (seen.get(key) ?? []).filter((t) => t > at - windowMs);
  return {
    hit(key, at = Date.now()) {
      const r = recent(key, at);
      if (r.length >= max) {
        seen.set(key, r);
        return false;
      }
      r.push(at);
      seen.set(key, r);
      if (seen.size > maxKeys) seen.clear(); // a memory guard against many fake keys
      return true;
    },
    retryAfter(key, at = Date.now()) {
      const r = recent(key, at);
      return r.length < max ? 0 : Math.max(1, Math.ceil((r[0]! + windowMs - at) / 1000));
    },
  };
}

/** The API's limits: every request (the dashboard polls every 2–3 s), writes, and the sign-in routes. */
export const LIMITS = {
  all: { max: 1200, windowMs: 60_000 },
  writes: { max: 120, windowMs: 60_000 },
  auth: { max: 30, windowMs: 10 * 60_000 },
} as const;
