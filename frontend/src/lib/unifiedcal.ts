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
