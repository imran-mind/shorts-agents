// Retries with backoff for network calls (YouTube, Telegram, Google OAuth). Never for Claude: a schema failure
// isn't fixed by asking again the same way, and every Claude call costs money.

export interface RetryOptions {
  tries?: number; // total attempts, default 3
  baseMs?: number; // first wait, doubled each time (default 1000)
  maxMs?: number; // cap for one wait, also for Retry-After (default 30 s)
  /** Also retry POST/PATCH/DELETE on network errors and 5xx. Only for calls that are safe to repeat. */
  retryWrites?: boolean;
  sleep?: (ms: number) => Promise<void>;
  onRetry?: (info: { attempt: number; waitMs: number; reason: string }) => void;
}

const SAFE = new Set(["GET", "HEAD", "PUT", "OPTIONS"]);

/** True when this status is worth another try. 429 is always safe: the server did nothing. */
export function retryableStatus(status: number, method: string, retryWrites = false): boolean {
  if (status === 429) return true;
  return status >= 500 && status <= 599 && (retryWrites || SAFE.has(method));
}

/** Retry-After in ms ("120" or an HTTP date), or null. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  if (/^\d+$/.test(header.trim())) return Number(header.trim()) * 1000;
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

export function backoffMs(attempt: number, baseMs: number, maxMs: number): number {
  return Math.min(maxMs, baseMs * 2 ** (attempt - 1));
}

const methodOf = (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
  (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();

/** A fetch that retries network errors, 429 and 5xx with exponential backoff (writes only on 429 unless retryWrites). */
export function retrying(doFetch: typeof fetch, opts: RetryOptions = {}): typeof fetch {
  const tries = opts.tries ?? 3;
  const baseMs = opts.baseMs ?? 1000;
  const maxMs = opts.maxMs ?? 30_000;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const method = methodOf(input, init);
    // A stream body can only be sent once.
    const repeatable = !(init?.body instanceof ReadableStream);
    for (let attempt = 1; ; attempt++) {
      let reason: string;
      let wait = backoffMs(attempt, baseMs, maxMs);
      try {
        const res = await doFetch(input, init);
        if (attempt >= tries || !repeatable || !retryableStatus(res.status, method, opts.retryWrites)) return res;
        reason = `HTTP ${res.status}`;
        wait = Math.min(maxMs, retryAfterMs(res.headers.get("retry-after")) ?? wait);
        await res.body?.cancel().catch(() => {});
      } catch (e) {
        const writeUnsafe = !opts.retryWrites && !SAFE.has(method);
        if (attempt >= tries || !repeatable || writeUnsafe) throw e;
        reason = e instanceof Error ? e.message : String(e);
      }
      opts.onRetry?.({ attempt, waitMs: wait, reason });
      await sleep(wait);
    }
  }) as typeof fetch;
}
