// Research agent (S40.1): my channel's normal and my genre (from my own channel). It no longer searches YouTube,
// discovers channels or looks for other creators' outliers; the web research brief replaces that (S40.2).
import { live } from "../lib/live.ts";
import { ask } from "../lib/llm.ts";
import type { CostWho } from "../lib/schemas.ts";
import { ensureGenre } from "./genre.ts";
import { median, multiple } from "../lib/stats.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { youtube, type YouTube } from "../lib/youtube.ts";

// ---------- My channel (S2.2) ----------

export interface MyChannelDeps {
  store: Pick<Store, "cfg" | "channelStats" | "today">;
  yt: Pick<YouTube, "channelByHandle" | "lastShorts">;
}

/**
 * Measures my channel: its last `research.lastN` Shorts, and my normal, the median views
 * of the newest `analytics.normalOverLast` of them. Saves and returns channel-stats.json.
 * A channel with no Shorts yet gets `median: null`.
 */
export async function measureMyChannel({ store, yt }: MyChannelDeps) {
  const cfg = store.cfg();
  const handle = cfg.handle.trim();
  if (!handle || handle.includes("[")) throw new Error('Set your channel handle in config.json ("handle": "@yourhandle")');

  const channel = await yt.channelByHandle(handle);
  if (!channel) throw new Error(`No YouTube channel has the handle ${handle}: check "handle" in config.json`);

  const shorts = await yt.lastShorts(channel.uploadsPlaylistId, cfg.research.lastN, cfg.research.maxSeconds);
  const basedOn = shorts.slice(0, cfg.analytics.normalOverLast);
  const normal = median(basedOn.map((v) => v.views));

  const stats = {
    date: store.today(),
    handle,
    channelId: channel.id,
    median: normal,
    basedOn: basedOn.length,
    shorts: shorts.map((v) => ({
      id: v.id,
      title: v.title,
      views: v.views,
      multiple: multiple(v.views, normal),
      publishedAt: v.publishedAt,
    })),
  };
  store.channelStats.set(stats);
  return stats;
}

// ---------- The research step ----------

export interface ResearchDeps {
  store: Pick<Store, "cfg" | "channelStats" | "today" | "genre" | "storage">;
  yt: Pick<YouTube, "hasKey" | "channelByHandle" | "lastShorts">;
  ask: typeof ask;
  now?: () => Date;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const num = (n: number) => Math.round(n).toLocaleString("en-US");
const list = (xs: string[], n = 6) => (xs.length > n ? `${xs.slice(0, n).join(", ")}…` : xs.join(", "));

export async function run(state: Run, deps: ResearchDeps = { store: defaultStore, yt: youtube, ask }): Promise<void> {
  const { store, yt } = deps;
  const now = deps.now ?? (() => new Date());
  const cost = (usd: number, ms: number, who?: CostWho) => state.addCost(usd, ms, "research", who);

  // 1. My channel (only my own Shorts: no search.list, no other channels). Useful, not needed: a problem is a note.
  let myTitles: string[] = [];
  let normal = "unknown";
  if (yt.hasKey()) {
    try {
      live(`▸ YouTube: measuring my channel ${store.cfg().handle}`);
      const mine = await measureMyChannel(deps);
      myTitles = mine.shorts.map((s) => s.title);
      normal = mine.median === null ? "unknown (no Shorts yet)" : `${num(mine.median)} views`;
      live(`▸ my channel: ${mine.shorts.length} Shorts, normal ${normal}`);
    } catch (e) {
      state.note(`research: my channel skipped: ${message(e)}`);
    }
  }

  // 2. My genre, from my profile and my own titles (cached; built from the profile alone without a channel).
  const { genre, built } = await ensureGenre({ store, ask: deps.ask, now }, myTitles, cost);
  live(`▸ your genre${built ? " (worked out again)" : ""}: ${genre.genre}`);
  live(`· covers: ${list(genre.topics)}`);
  state.genre = genre.genre;
  state.note(`research: genre ${genre.genre}; my normal ${normal}; no other channels searched`);
}
