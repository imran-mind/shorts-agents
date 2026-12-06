// Videos per user per day (E17): a fair share of the shared server. USER_DAILY_VIDEOS in .env (default 3; 0 = no limit).
// The owner has no limit. A new video is a new run file today; resuming a run, re-running a step or an edit isn't one.
export const DEFAULT_DAILY_VIDEOS = 3;

/** The limit for a user, or null for none (the owner, or USER_DAILY_VIDEOS=0). A bad value keeps the default. */
export function dailyVideoLimit(env: { USER_DAILY_VIDEOS?: string }, owner: boolean): number | null {
  if (owner) return null;
  const raw = env.USER_DAILY_VIDEOS?.trim() ?? "";
  if (raw === "0") return null;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n > 0 && String(n) === raw ? n : DEFAULT_DAILY_VIDEOS;
}

/** The job env's limit (SHORTS_DAILY_VIDEOS, set per user by users.envFor), or null for none. */
export function jobVideoLimit(env: { SHORTS_DAILY_VIDEOS?: string }): number | null {
  const n = Number.parseInt(env.SHORTS_DAILY_VIDEOS ?? "", 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** New videos today: run ids "YYYY-MM-DD" and "YYYY-MM-DD-n" for today's local date. */
export function videosToday(runIds: readonly string[], today: string): number {
  return runIds.filter((id) => id === today || (id.startsWith(`${today}-`) && /^\d+$/.test(id.slice(today.length + 1)))).length;
}

/** Why a new video can't start today, or null. */
export function limitReached(made: number, limit: number | null): string | null {
  if (limit === null || made < limit) return null;
  return `You've made ${made} video${made === 1 ? "" : "s"} today (the limit is ${limit}): it resets at midnight`;
}
