// E58 S58.7 (#247): a new time zone keeps every scheduled post at the same moment and shows its new local time.
import type { AppPost, PostPlatform } from "../api/types.ts";
import { instant, wall } from "./planner.ts";

/** null: nothing to change. */
export function rezone(post: AppPost, from: string, to: string): AppPost | null {
  const zone = post.zone ?? from;
  const times = Object.entries(post.times) as [PostPlatform, string][];
  if (post.status !== "scheduled" || !post.day || !times.length || zone === to) return null;
  const at = times.map(([k, t]) => [k, wall(to, new Date(instant(zone, post.day!, t)))] as const);
  const day = at.map(([, w]) => w.day).sort()[0]!;
  return { ...post, zone: to, day, times: Object.fromEntries(at.map(([k, w]) => [k, w.time])), version: post.version + 1 };
}
