// E47 S47.5 (#171): videos and posts per user per month, in the user's time zone. Limits come from the environment
// until billing (E59). A use is claimed under a key, so a second click claims nothing more and a failed job gives it
// back; the version check on the month's document keeps two claims at once from going over the limit.
import type { AppUsage } from "../api/types.ts";
import { PostRefused, type Doc, type PostStore } from "./posts.ts";

export type UsageDoc = Doc & { videos: string[]; posts: string[] };
export interface Limits {
  videos: number;
  posts: number;
  /** Write again and new pictures count nothing (not decided by the owner: a switch). */
  redoFree: boolean;
}

const count = (v: string | undefined, or: number) => (/^\d+$/.test(v?.trim() ?? "") ? Number(v) : or);
export const limitsFrom = (env: NodeJS.ProcessEnv): Limits => ({ videos: count(env.APP_VIDEOS_PER_MONTH, 10), posts: count(env.APP_POSTS_PER_MONTH, 30), redoFree: env.APP_REDO_FREE !== "false" });

export function monthOf(now: Date, timeZone: string): string {
  const part = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", timeZone });
  return part.format(now).slice(0, 7);
}
const renews = (month: string): string => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
};

export async function usage(store: PostStore, userId: string, limits: Limits, month: string): Promise<AppUsage> {
  const doc = await store.get<UsageDoc>(userId, "usage", month);
  return {
    videos: { used: doc?.videos.length ?? 0, limit: limits.videos },
    posts: { used: doc?.posts.length ?? 0, limit: limits.posts },
    renews: renews(month),
  };
}

async function change(store: PostStore, userId: string, month: string, now: Date, apply: (d: UsageDoc) => boolean): Promise<void> {
  for (let i = 0; i < 20; i++) {
    const old = await store.get<UsageDoc>(userId, "usage", month);
    const at = now.toISOString();
    const next = (old ? structuredClone(old) : { id: month, version: 0, createdAt: at, updatedAt: at, videos: [], posts: [] }) as UsageDoc;
    if (!apply(next)) return;
    const was = next.version;
    if (await store.put<UsageDoc>(userId, "usage", { ...next, version: was + 1, updatedAt: at }, was)) return;
  }
  throw new PostRefused("Busy. Try again", 409);
}

/** Takes what these keys need, all or nothing. A key already taken costs nothing. */
export async function claim(store: PostStore, userId: string, limits: Limits, month: string, now: Date, keys: { videos?: string[]; posts?: string[] }): Promise<void> {
  await change(store, userId, month, now, (d) => {
    let changed = false;
    for (const kind of ["videos", "posts"] as const) {
      const fresh = [...new Set(keys[kind] ?? [])].filter((k) => !d[kind].includes(k));
      if (!fresh.length) continue;
      if (d[kind].length + fresh.length > limits[kind]) throw new PostRefused(`You have used all ${limits[kind]} ${kind} this month.`, 409);
      d[kind].push(...fresh);
      changed = true;
    }
    return changed;
  });
}

/** A failed job gives its use back. */
export async function release(store: PostStore, userId: string, month: string, now: Date, keys: { videos?: string[]; posts?: string[] }): Promise<void> {
  await change(store, userId, month, now, (d) => {
    const before = d.videos.length + d.posts.length;
    d.videos = d.videos.filter((k) => !keys.videos?.includes(k));
    d.posts = d.posts.filter((k) => !keys.posts?.includes(k));
    return d.videos.length + d.posts.length !== before;
  });
}
