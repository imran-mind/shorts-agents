// E53 S53.1 (#211): the one place that picks times for posts (Time, Calendar and Done ask the API; the dashboard has no
// copy). Pure: the same input always gives the same answer. A time is a wall-clock day + "HH:MM" in the user's zone,
// so it stays right after a clock change; instants are only used to compare.
import { tzOffsetMinutes, zonedTime } from "./schedule.ts";
import type { AppPost, AppSettings, PlannedTime, PostPlatform, TimeWay } from "../api/types.ts";

export const CLOSE_HOURS = 3;
const FIRST_HOUR = 7;
const LAST_HOUR = 22;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const pad = (n: number) => String(n).padStart(2, "0");
export const instant = (zone: string, day: string, time: string): number => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const [hh, mm] = time.split(":").map(Number) as [number, number];
  return zonedTime(zone, y, m - 1, d, hh, mm).getTime();
};
/** The day and time on the zone's clock. */
export function wall(zone: string, at: Date): { day: string; time: string } {
  const local = new Date(at.getTime() + tzOffsetMinutes(zone, at) * 60_000).toISOString();
  return { day: local.slice(0, 10), time: local.slice(11, 16) };
}
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export interface Taken {
  platform: PostPlatform;
  day: string;
  at: number;
}

/** Times other posts already have (scheduled, posted or failed), as instants. */
export function takenBy(posts: AppPost[], zone: string): Taken[] {
  return posts.flatMap((p) =>
    (p.status === "draft" && !p.held) || !p.day
      ? []
      : p.platforms.flatMap((platform) => {
          const time = p.times[platform];
          return time ? [{ platform, day: p.day!, at: instant(p.zone ?? zone, p.day!, time) }] : [];
        }),
  );
}

export interface PlanInput {
  way: TimeWay;
  count: number;
  zone: string;
  now: Date;
  plan: AppSettings["plan"];
  usualTimes: string[];
  taken: Taken[];
  /** "one a day": start here (the day clicked in the calendar). "one day": the day. */
  from?: string | null;
}

/** One time per post, in order. */
export function planTimes(i: PlanInput): { day: string; time: string }[] {
  const now = wall(i.zone, i.now);
  if (i.way === "now") return Array.from({ length: i.count }, () => now);
  const start = i.from && i.from > now.day ? i.from : now.day;
  const later = (day: string, time: string) => instant(i.zone, day, time) > i.now.getTime();
  const out: { day: string; time: string }[] = [];
  if (i.way === "daily") {
    const days = i.plan.days.length ? i.plan.days : [...WEEKDAYS];
    const busy = new Set(i.taken.map((t) => wall(i.zone, new Date(t.at)).day));
    for (let day = start; out.length < i.count; day = addDays(day, 1)) {
      if (!days.includes(WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]!) || busy.has(day) || !later(day, i.plan.time)) continue;
      out.push({ day, time: i.plan.time });
    }
    return out;
  }
  // All in one day: the usual times first, then the free hour farthest from everything. A full day goes on to the next.
  const hours = Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, h) => `${pad(FIRST_HOUR + h)}:00`);
  for (let day = start; out.length < i.count; day = addDays(day, 1)) {
    const used = i.taken.map((t) => t.at);
    const gap = (time: string) => Math.min(Infinity, ...used.map((u) => Math.abs(instant(i.zone, day, time) - u)));
    const use = (time: string) => (out.push({ day, time }), used.push(instant(i.zone, day, time)));
    for (const time of [...new Set(i.usualTimes)].sort()) if (out.length < i.count && later(day, time) && gap(time) >= CLOSE_HOURS * 3_600_000) use(time);
    while (out.length < i.count) {
      const free = hours.filter((t) => later(day, t) && gap(t) > 0);
      if (!free.length) break;
      use(free.reduce((best, t) => (gap(t) > gap(best) ? t : best)));
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time));
}

/** Posts for one platform less than 3 hours apart: one entry per pair. */
export function closeTimes(all: Taken[]): { platform: PostPlatform; first: number; second: number }[] {
  const sorted = [...all].sort((a, b) => a.at - b.at);
  return sorted.flatMap((a, n) => {
    const b = sorted.slice(n + 1).find((x) => x.platform === a.platform);
    return b && b.at - a.at < CLOSE_HOURS * 3_600_000 ? [{ platform: a.platform, first: a.at, second: b.at }] : [];
  });
}

/** The times for these posts, one time on every platform of a post. */
export function planPosts(posts: AppPost[], others: AppPost[], i: Omit<PlanInput, "count" | "taken">): PlannedTime[] {
  const ids = new Set(posts.map((p) => p.id));
  const times = planTimes({ ...i, count: posts.length, taken: takenBy(others.filter((p) => !ids.has(p.id)), i.zone) });
  return posts.map((p, n) => ({ id: p.id, day: times[n]!.day, times: Object.fromEntries(p.platforms.map((k) => [k, times[n]!.time])) }));
}
