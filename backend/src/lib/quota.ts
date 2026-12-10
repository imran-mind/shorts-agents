// E24 (issue #25): videos per user per day for the beta. Pure: the day boundary (midnight in `quota.timezone`,
// Asia/Kolkata by default), each user's effective limit, what counts as a video today and what is refunded.
// Where the numbers live: the global default and the timezone in the OWNER's settings (`quota.defaultDaily`,
// `quota.timezone`); a user's own override and "reset today" in their settings (`quota.daily`, `quota.resetAt`);
// all saved with the profile (MongoDB when set). Later a subscription plan's limit can replace `override` here.

export const DEFAULT_DAILY_VIDEOS = 1;
export const QUOTA_TIMEZONE = "Asia/Kolkata";
export const QUOTA_CODE = "DAILY_QUOTA_EXCEEDED";

/** The calendar day (YYYY-MM-DD) of `d` in `tz`. */
export function dayIn(tz: string, d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** The timezone's offset from UTC at `d`, in minutes (Asia/Kolkata: 330). */
function offsetMinutes(tz: string, d: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!);
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60_000);
}

/** When today's quota resets: the next midnight in `tz`, as an ISO time. */
export function resetsAt(tz: string, now: Date): string {
  const [y, m, day] = dayIn(tz, now).split("-").map(Number) as [number, number, number];
  const midnightUtc = Date.UTC(y, m - 1, day + 1);
  const guess = new Date(midnightUtc - offsetMinutes(tz, new Date(midnightUtc)) * 60_000);
  return new Date(midnightUtc - offsetMinutes(tz, guess) * 60_000).toISOString();
}

/** A timezone name Intl knows (else the default is used). */
export function validTimezone(tz: string | undefined): string {
  try {
    if (tz) {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return tz;
    }
  } catch {
    /* falls through */
  }
  return QUOTA_TIMEZONE;
}

export interface LimitInput {
  /** The owner (OWNER_EMAIL's user) or a user marked unlimited: no limit, no counter. */
  unlimited: boolean;
  /** The user's own limit (set by the owner), or null for the default. */
  override: number | null | undefined;
  /** The global default (owner's settings); null = none. */
  defaultDaily: number | null;
}

/** The limit that applies, or null for none. */
export function effectiveLimit(i: LimitInput): number | null {
  if (i.unlimited) return null;
  return typeof i.override === "number" && Number.isInteger(i.override) && i.override >= 0 ? i.override : i.defaultDaily;
}

/** What a run file needs for the count. */
export interface RunForQuota {
  date: string;
  /** ISO time the run was started as a new video (E24); older runs: their first step's time or their id's date. */
  startedAt?: string;
  timing?: unknown;
  done?: string[];
  failed?: string | null;
  current?: string | null;
  /** The user cancelled it before it made anything. */
  cancelled?: boolean;
}

/** When a run started: startedAt, else its earliest timed step, else noon UTC of its id's day. */
export function startOf(run: RunForQuota): Date {
  if (run.startedAt && !Number.isNaN(Date.parse(run.startedAt))) return new Date(run.startedAt);
  const times = Object.values((run.timing ?? {}) as Record<string, { started?: string }>)
    .map((t) => Date.parse(t?.started ?? ""))
    .filter((n) => !Number.isNaN(n));
  if (times.length) return new Date(Math.min(...times));
  return new Date(`${run.date.slice(0, 10)}T12:00:00Z`);
}

/**
 * A run that doesn't use up a video: it failed (a system or AI provider error) before a video was made, or the user
 * cancelled it before it made one. Re-renders (edits, layout switches) never start a new run, so they never count.
 */
export function refunded(run: RunForQuota, refundFailed = true): boolean {
  const made = (run.done ?? []).includes("video");
  if (made) return false;
  if (run.cancelled) return true;
  return refundFailed && !!run.failed && !run.current;
}

export interface UsageOptions {
  tz: string;
  now: Date;
  /** "Reset today's usage": runs started before it don't count. */
  resetAt?: string | null;
  refundFailed?: boolean;
}

/** New videos started today (in tz) that count. */
export function usedToday(runs: readonly RunForQuota[], o: UsageOptions): number {
  const today = dayIn(o.tz, o.now);
  const reset = o.resetAt ? Date.parse(o.resetAt) : NaN;
  return runs.filter((r) => {
    const start = startOf(r);
    if (dayIn(o.tz, start) !== today) return false;
    if (!Number.isNaN(reset) && start.getTime() < reset) return false;
    return !refunded(r, o.refundFailed ?? true);
  }).length;
}

export interface Quota {
  used: number;
  limit: number | null;
  remaining: number | null;
  resetsAt: string;
  unlimited: boolean;
}

export function quotaOf(used: number, limit: number | null, tz: string, now: Date): Quota {
  return { used, limit, remaining: limit === null ? null : Math.max(0, limit - used), resetsAt: resetsAt(tz, now), unlimited: limit === null };
}

/** "1 video" / "3 videos". */
export const videos = (n: number): string => `${n} video${n === 1 ? "" : "s"}`;

/** The refusal (HTTP 429): the clear message, its code and the numbers. Null while there's room. */
export function quotaExceeded(q: Quota): { error: string; code: typeof QUOTA_CODE; limit: number; used: number; resetsAt: string } | null {
  if (q.limit === null || q.used < q.limit) return null;
  return {
    error: `Your daily video quota is used up: you can create ${videos(q.limit)} per day. It resets at 12:00 AM IST. Need more? Contact the admin.`,
    code: QUOTA_CODE,
    limit: q.limit,
    used: q.used,
    resetsAt: q.resetsAt,
  };
}

/** The global default: the owner's saved one, else USER_DAILY_VIDEOS (0 = none), else 1. */
export function globalDefault(saved: number | null | undefined, env: { USER_DAILY_VIDEOS?: string }): number | null {
  if (typeof saved === "number") return saved;
  const raw = env.USER_DAILY_VIDEOS?.trim() ?? "";
  if (raw === "0") return null;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n > 0 && String(n) === raw ? n : DEFAULT_DAILY_VIDEOS;
}

/** The job env's limit (SHORTS_DAILY_VIDEOS, set per user by users.envFor), or null for none. */
export function jobVideoLimit(env: { SHORTS_DAILY_VIDEOS?: string }): number | null {
  const raw = env.SHORTS_DAILY_VIDEOS ?? "";
  return /^\d+$/.test(raw) ? Number(raw) : null; // "none" or unset: no limit
}

type QuotaSettings = { defaultDaily: number | null; timezone: string; refundFailed: boolean; daily: number | null; unlimited: boolean; resetAt: string | null };

/** A user's limit: none for the owner or an unlimited user, else their own, else the global default. */
export function limitFor(owner: boolean, mine: Pick<QuotaSettings, "daily" | "unlimited">, global: Pick<QuotaSettings, "defaultDaily">, env: { USER_DAILY_VIDEOS?: string }): number | null {
  return effectiveLimit({ unlimited: owner || mine.unlimited, override: mine.daily, defaultDaily: globalDefault(global.defaultDaily, env) });
}

/** The run files that may have started today in any timezone: run ids from yesterday on (server's local date). */
export function recentRunIds(ids: readonly string[], now: Date): string[] {
  const yesterday = new Date(now.getTime() - 36 * 3600_000).toISOString().slice(0, 10);
  return ids.filter((id) => id.slice(0, 10) >= yesterday);
}

export interface QuotaChange {
  at: string;
  by: string;
  user: string;
  field: string;
  from: string;
  to: string;
}

/** Adds an audit line, keeping the last 200. */
export function audited(log: readonly QuotaChange[], change: QuotaChange): QuotaChange[] {
  return [...log, change].slice(-200);
}

/** What usage needs from a store (lib/store.ts's Store fits). */
export interface QuotaStore {
  allRuns(): string[];
  runState(id: string): RunForQuota;
  cfg(): { quota: { resetAt: string | null } };
}

/** A user's quota now: their runs started today (in tz) that count, against `limit`. */
export function usageOf(store: QuotaStore, limit: number | null, o: { tz: string; now: Date; refundFailed: boolean }): Quota {
  const runs = recentRunIds(store.allRuns(), o.now).map((id) => store.runState(id));
  const used = usedToday(runs, { tz: o.tz, now: o.now, resetAt: store.cfg().quota.resetAt, refundFailed: o.refundFailed });
  return quotaOf(used, limit, o.tz, o.now);
}

/** Inside a job: the quota from the env users.envFor set (no SHORTS_DAILY_VIDEOS: no limit, as with login off). */
export function jobQuota(store: QuotaStore, env: NodeJS.ProcessEnv, now: Date): Quota {
  return usageOf(store, jobVideoLimit(env), { tz: validTimezone(env.SHORTS_QUOTA_TZ), now, refundFailed: env.SHORTS_QUOTA_REFUND !== "0" });
}
