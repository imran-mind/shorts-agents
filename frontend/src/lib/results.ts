// E57 S57.2 (#237): what is working, from the posted posts and their latest numbers. A post counts in the period of
// its day (the user's own zone). "Before" is the same number of days just before. Pure.
import type { AppPost, Delivery, PostPlatform } from "@contract";
import { shift } from "./unifiedcal.ts";

export type Period = "7" | "30" | "all";
export type Metric = "views" | "likes" | "comments";
export const METRICS: [Metric, string][] = [["views", "Views"], ["likes", "Likes"], ["comments", "Comments"]];

export interface Totals {
  /** A post on two platforms counts once. */
  posts: number;
  /** null: no platform gave this number. */
  views: number | null;
  likes: number | null;
  comments: number | null;
}

const sent = (p: AppPost, only?: PostPlatform): Delivery[] => p.deliveries.filter((d) => d.state === "posted" && (!only || d.platform === only));

export function totals(posts: AppPost[], only?: PostPlatform): Totals {
  const mine = posts.filter((p) => sent(p, only).length);
  const sum = (k: Metric) => {
    const got = mine.flatMap((p) => sent(p, only).flatMap((d) => d[k] ?? []));
    return got.length ? got.reduce((a, b) => a + b, 0) : null;
  };
  return { posts: mine.length, views: sum("views"), likes: sum("likes"), comments: sum("comments") };
}

/** The posted posts of this period, and of the one before (none for All time). */
export function periods(posts: AppPost[], period: Period, today: string): { now: AppPost[]; before: AppPost[] | null } {
  const out = posts.filter((p) => p.day && sent(p).length);
  if (period === "all") return { now: out, before: null };
  const n = Number(period);
  const from = shift(today, 1 - n);
  return { now: out.filter((p) => p.day! >= from && p.day! <= today), before: out.filter((p) => p.day! >= shift(from, -n) && p.day! < from) };
}

export function compared(now: number | null, before: number | null): string {
  if (now === null || before === null) return "";
  if (now === before) return "Same as before";
  if (!before) return "Up from 0";
  const percent = Math.round((Math.abs(now - before) / before) * 100);
  return percent ? `${now > before ? "Up" : "Down"} ${percent}%` : "Same as before";
}

/** The most seen posts that have a view count. */
export const best = (posts: AppPost[], only?: PostPlatform): AppPost[] =>
  posts
    .flatMap((post) => {
      const views = totals([post], only).views;
      return views === null ? [] : [{ post, views }];
    })
    .sort((a, b) => b.views - a.views)
    .slice(0, 3)
    .map((x) => x.post);

/** S57.3: nothing to show yet: no post has a number, and none has been out for a day. */
export const noNumbers = (posts: AppPost[], today: string, only?: PostPlatform): boolean =>
  !posts.some((p) => sent(p, only).length && ((p.day && p.day < today) || sent(p, only).some((d) => METRICS.some(([k]) => d[k] !== undefined))));

/** S57.4: the smallest number of posts with views before there is a tip. */
export const TIP_POSTS = 3;
export interface Tip {
  text: string;
  /** What Create opens with. */
  pick: Record<string, string>;
}

/** One rule: a post with more than twice the views of the next best. No clear winner, no tip. */
export function tip(posts: AppPost[], period: Period, only?: PostPlatform): Tip | null {
  const seen = posts.filter((p) => totals([p], only).views !== null);
  if (seen.length < TIP_POSTS) return null;
  const [first, second] = best(seen, only);
  if (!(totals([first!], only).views! > 2 * totals([second!], only).views!)) return null;
  const kind = first!.kind;
  const name = kind === "video" ? "video" : kind === "image" ? "photo" : kind === "carousel" ? "carousel" : kind === "pdf" ? "PDF" : "text post";
  const when = period === "7" ? "this week" : "next";
  return {
    text: `Your ${name} ${first!.title || "Post"} got more than twice the views of your next best post. Make one more ${name} ${when}.`,
    pick: kind === "video" ? { mode: "video" } : { mode: "one", type: kind === "short" ? "text" : kind },
  };
}
