// Analytics (run by `tick`): stats snapshots of my posted videos at day 1/3/7/30.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createAuth } from "../lib/oauth.ts";
import type { Posted, Snapshot } from "../lib/schemas.ts";
import { readJSON, writeJSON, type Store } from "../lib/store.ts";
import { createAnalytics, type Analytics, type YouTube } from "../lib/youtube.ts";

const DAY = 86_400_000;

/**
 * The check due now: the latest day in `days` that has passed since postAt and has no snapshot yet.
 * Older missed checks are skipped, never back-filled with today's numbers.
 */
export function dueDay(postAt: string, now: Date, days: number[], taken: number[]): number | null {
  const age = now.getTime() - Date.parse(postAt);
  if (!(age >= 0)) return null;
  const passed = days.filter((d) => age >= d * DAY).sort((a, b) => b - a);
  const latest = passed[0];
  if (latest === undefined) return null;
  return taken.some((t) => t >= latest) ? null : latest;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Adds a snapshot unless that day already has one. */
export const withSnapshot = (stats: Snapshot[] | undefined, snap: Snapshot): Snapshot[] =>
  stats?.some((s) => s.day === snap.day) ? stats : [...(stats ?? []), snap];

export interface AnalyticsDeps {
  store: Pick<Store, "cfg" | "posted">;
  /** Public counts (Data API with the API key), or null without YT_API_KEY. */
  yt: Pick<YouTube, "videoStats"> | null;
  /** My channel's Analytics, or null without a login. */
  analytics: Analytics | null;
  now: () => Date;
}

export function analyticsFromEnv(dataDir: string): Analytics | null {
  const auth = createAuth({ clientId: process.env.YT_CLIENT_ID, clientSecret: process.env.YT_CLIENT_SECRET, dataDir });
  if (!process.env.YT_CLIENT_ID || !process.env.YT_CLIENT_SECRET || !auth.loggedIn()) return null;
  return createAnalytics({ accessToken: () => auth.accessToken() });
}

/** Takes every due snapshot. Returns one line per video checked. */
export async function snapshotAll(deps: AnalyticsDeps): Promise<string[]> {
  const cfg = deps.store.cfg();
  const now = deps.now();
  const posted = deps.store.posted.get();
  const due = posted.flatMap((p) => {
    if (!p.youtubeId || !p.postAt) return [];
    const day = dueDay(p.postAt, now, cfg.analytics.checkAfterDays, (p.stats ?? []).map((s) => s.day));
    return day === null ? [] : [{ p, day, youtubeId: p.youtubeId, postAt: p.postAt }];
  });
  if (!due.length) return [];
  if (!deps.yt && !deps.analytics) return ["analytics: stats are due but there's no YT_API_KEY and no YouTube login"];

  const lines: string[] = [];
  const pub = deps.yt ? new Map((await deps.yt.videoStats(due.map((d) => d.youtubeId))).map((v) => [v.id, v])) : new Map();
  let next: Posted = posted;
  for (const d of due) {
    let snap: Snapshot | null = null;
    if (deps.analytics) {
      try {
        // Analytics counts by the channel's days; start the day before so the first hours are in.
        const m = await deps.analytics.video(d.youtubeId, ymd(new Date(Date.parse(d.postAt) - DAY)), ymd(now));
        const views = pub.get(d.youtubeId)?.views ?? m?.views;
        if (m && views !== undefined) snap = { day: d.day, at: now.toISOString(), ...m, views, source: "analytics" };
      } catch (e) {
        lines.push(`analytics: ${d.p.episode}: ${e instanceof Error ? e.message : e}; using public counts`);
      }
    }
    if (!snap) {
      const v = pub.get(d.youtubeId);
      if (!v) {
        lines.push(`analytics: ${d.p.episode}: no stats available yet (video ${d.youtubeId})`);
        continue;
      }
      snap = { day: d.day, at: now.toISOString(), views: v.views, likes: v.likes ?? undefined, comments: v.comments ?? undefined, source: "public" };
    }
    next = next.map((x) => (x.episode === d.p.episode ? { ...x, stats: withSnapshot(x.stats, snap) } : x));
    if (d.p.archive && existsSync(d.p.archive)) {
      const file = join(d.p.archive, "stats.json");
      const old = readJSON(file, {}) as { snapshots?: Snapshot[] };
      writeJSON(file, { episode: d.p.episode, youtubeId: d.youtubeId, snapshots: withSnapshot(old.snapshots, snap) });
    }
    lines.push(`analytics: ${d.p.episode} day ${d.day}: ${snap.views} views${snap.source === "public" ? " (public counts only)" : ""}`);
  }
  deps.store.posted.set(next);
  return lines;
}
