// E56 S56.1 (#230): the new app's calendar, worked out from the posts of a date range. Days are "YYYY-MM-DD". Pure.
import type { AppPost } from "@contract";

export const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const mondayOf = (day: string): string => shift(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

const month = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
const date = (day: string) => Number(day.slice(8));

/** "21 to 27 December", "28 December to 3 January". */
export function weekTitle(monday: string): string {
  const sunday = shift(monday, 6);
  return `${date(monday)}${month(monday) === month(sunday) ? "" : ` ${month(monday)}`} to ${date(sunday)} ${month(sunday)}`;
}

export const WORDS = { posted: "Posted", scheduled: "Scheduled", failed: "Failed", draft: "Needs you" } as const;
export const statusWord = (p: AppPost): string => (p.status === "draft" && (p.held || p.detail === "making") ? "Being made" : WORDS[p.status]);

/** A post's earliest time, "" when it has none. */
export const firstTime = (p: AppPost): string => p.platforms.flatMap((k) => p.times[k] ?? []).sort()[0] ?? "";

/** A day's posts, early to late: more than 5 shows 4 and how many are left. */
export function dayCards(posts: AppPost[], day: string): { shown: AppPost[]; more: number } {
  const mine = posts.filter((p) => p.day === day).sort((a, b) => firstTime(a).localeCompare(firstTime(b)) || a.createdAt.localeCompare(b.createdAt));
  return mine.length > 5 ? { shown: mine.slice(0, 4), more: mine.length - 4 } : { shown: mine, more: 0 };
}

// S56.2 (#231): the month, as full weeks from Monday.
export const monthDays = (day: string): string[] => {
  const first = `${day.slice(0, 7)}-01`;
  const last = shift(shiftMonth(first, 1), -1);
  const days: string[] = [];
  for (let d = mondayOf(first); d <= shift(mondayOf(last), 6); d = shift(d, 1)) days.push(d);
  return days;
};
/** The first of the month `n` months away. */
export const shiftMonth = (day: string, n: number): string => {
  const d = new Date(`${day.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};
export const monthName = (day: string): string => `${month(day)} ${day.slice(0, 4)}`;

/** Up to 3 lines; more shows 2 and how many are left. `needs`: something is failed or waits for the user. */
export function monthCell(posts: AppPost[], day: string): { all: number; shown: AppPost[]; more: number; needs: boolean } {
  const mine = posts.filter((p) => p.day === day).sort((a, b) => firstTime(a).localeCompare(firstTime(b)) || a.createdAt.localeCompare(b.createdAt));
  const shown = mine.length > 3 ? mine.slice(0, 2) : mine;
  return { all: mine.length, shown, more: mine.length - shown.length, needs: mine.some((p) => p.status === "failed" || statusWord(p) === WORDS.draft) };
}

/** S56.4: two posts for one platform under 3 hours apart on a day, as S53 warns. */
export function closeInDay(posts: AppPost[]): { platform: AppPost["platforms"][number]; first: string; second: string }[] {
  const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const all = posts.flatMap((p) => p.platforms.flatMap((platform) => (p.times[platform] ? [{ platform, time: p.times[platform]! }] : []))).sort((a, b) => a.time.localeCompare(b.time));
  return all.flatMap((a, n) => {
    const b = all.slice(n + 1).find((x) => x.platform === a.platform);
    return b && minutes(b.time) - minutes(a.time) < 180 ? [{ platform: a.platform, first: a.time, second: b.time }] : [];
  });
}
