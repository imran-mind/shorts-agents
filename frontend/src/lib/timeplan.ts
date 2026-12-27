// E53 (#212): the words of the Time screen. The times themselves come from the API (the backend's planner).
import type { AppPost, AppSettings, PlannedTime } from "@contract";
import { timeText as instantText } from "./when.ts";

type Days = AppSettings["plan"]["days"];
export const POSTING: { value: string; label: string; days: Days }[] = [
  { value: "daily", label: "Every day", days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] },
  { value: "three", label: "Three days a week", days: ["Mon", "Wed", "Fri"] },
  { value: "weekly", label: "Once a week", days: ["Mon"] },
];
export const postingOf = (days: Days): string => (days.length >= 7 || !days.length ? "daily" : days.length >= 2 ? "three" : "weekly");

export const posts = (n: number): string => `${n} ${n === 1 ? "post" : "posts"}`;

/** "5 posts in 6 days, at 7:00 PM" */
export function spreadNote(items: PlannedTime[], at: string): string {
  const days = items.map((i) => Date.parse(`${i.day}T00:00:00Z`)).sort((a, b) => a - b);
  const span = days.length ? (days.at(-1)! - days[0]!) / 86_400_000 + 1 : 0;
  return `${posts(items.length)} in ${span} ${span === 1 ? "day" : "days"}, at ${instantText(at, "12")}`;
}

/** The posts that get a time: approved ones go out; a video being made only keeps its place. */
export function forTime(all: AppPost[]): { going: AppPost[]; making: AppPost[]; unapproved: number } {
  const drafts = all.filter((p) => p.status === "draft");
  return { going: drafts.filter((p) => p.detail === "approved"), making: drafts.filter((p) => p.detail === "making"), unapproved: drafts.filter((p) => p.detail === "check").length };
}

/** #209: a scheduled post that only the user can send. */
export const onlyByHand = (p: AppPost): boolean => !!p.byHand?.length && p.byHand.length === p.platforms.length;

/** Today on this device, "2026-12-28". */
export const today = (): string => new Date().toLocaleDateString("en-CA");

/** S53.3: what that day already has, with its first platform's time. */
export const onDay = (all: AppPost[], day: string): { post: AppPost; time: string }[] =>
  all.flatMap((p) => (p.status !== "draft" && p.day === day && p.platforms[0] && p.times[p.platforms[0]] ? [{ post: p, time: p.times[p.platforms[0]]! }] : []));

/** S53.5: the Done screen's title for what was scheduled, sent now and left over. */
export function doneTitle(scheduled: number, now: number, left: number, reminders = 0): string {
  if (reminders && reminders === scheduled + now) return `${posts(reminders)} ready, reminders set`;
  if (now && !scheduled) return `${posts(now)} on the way`;
  if (scheduled || now) return `${posts(scheduled + now)} scheduled`;
  return left ? `${posts(left)} still ${left === 1 ? "needs" : "need"} you. See ${left === 1 ? "it" : "them"} below.` : "Nothing is scheduled";
}
