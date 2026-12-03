// Research agent: my channel's normal, then outlier Shorts in the niche.
import type { Config, ContentMap, DiscoveredChannels, Outlier } from "../lib/schemas.ts";
import { median, multiple } from "../lib/stats.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { matchesTopic } from "../lib/text.ts";
import { youtube, type Video, type YouTube } from "../lib/youtube.ts";

const MAX_OUTLIERS = 15;
const MIN_CHANNEL_MEDIAN = 50;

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

// ---------- Pure steps (tested directly) ----------

/** Shorts with views ≥ `threshold` × the channel's median, as outliers. */
export function findOutliers(shorts: Video[], channelNormal: number, threshold: number): Outlier[] {
  return shorts
    .filter((v) => v.views >= threshold * channelNormal)
    .map((v) => ({
      id: v.id,
      url: v.url,
      title: v.title,
      channel: v.channelTitle,
      views: v.views,
      channelNormal,
      multiple: multiple(v.views, channelNormal) ?? 0,
    }));
}

/** Removes outliers whose title matches a topic I've already made. */
export function dropMadeTopics(outliers: Outlier[], contentMap: ContentMap): { kept: Outlier[]; dropped: Outlier[] } {
  const made = contentMap.filter((t) => t.status === "made").map((t) => t.topic);
  const kept: Outlier[] = [];
  const dropped: Outlier[] = [];
  for (const o of outliers) (made.some((topic) => matchesTopic(o.title, topic)) ? dropped : kept).push(o);
  return { kept, dropped };
}

/** One entry per video id (the highest multiple wins), best first, at most `max`. */
export function rankOutliers(outliers: Outlier[], max = MAX_OUTLIERS): Outlier[] {
  const best = new Map<string, Outlier>();
  for (const o of outliers) if ((best.get(o.id)?.multiple ?? -1) < o.multiple) best.set(o.id, o);
  return [...best.values()].toSorted((a, b) => b.multiple - a.multiple).slice(0, max);
}

/** Search queries that are real (the config template has "..."). */
export const realQueries = (cfg: Config) => cfg.research.searches.map((q) => q.trim()).filter((q) => q && q !== "...");

// ---------- The research step ----------

export interface ResearchDeps {
  store: Pick<Store, "cfg" | "channelStats" | "contentMap" | "discoveredChannels" | "today">;
  yt: Pick<YouTube, "hasKey" | "channelByHandle" | "uploadsPlaylist" | "lastShorts" | "search">;
}

interface Target {
  id: string;
  title: string;
  uploads: string;
  why?: string; // set for channels discovered this run
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const num = (n: number) => Math.round(n).toLocaleString("en-US");

export async function run(state: Run, deps: ResearchDeps = { store: defaultStore, yt: youtube }): Promise<void> {
  const { store, yt } = deps;
  const cfg = store.cfg();
  const r = cfg.research;
  state.outliers = [];

  if (!yt.hasKey()) {
    state.note("research: no YT_API_KEY in .env, so no outliers today");
    return;
  }

  // 0. My channel. Research is still useful without it, so a problem here is only noted.
  let myId: string | null = null;
  try {
    const mine = await measureMyChannel(deps);
    myId = mine.channelId;
    state.note(`research: my normal ${mine.median === null ? "unknown (no Shorts yet)" : `${num(mine.median)} views`}`);
  } catch (e) {
    state.note(`research: my channel skipped: ${message(e)}`);
  }

  // 1. Channels I already follow: from config, and discovered ones still kept.
  const discovered = store.discoveredChannels.get();
  const targets = new Map<string, Target>();
  for (const ref of r.channels) {
    try {
      const target = await resolveChannel(yt, ref);
      if (target) targets.set(target.id, target);
      else state.note(`research: channel ${ref} from config not found`);
    } catch (e) {
      state.note(`research: channel ${ref} skipped: ${message(e)}`);
    }
  }
  for (const d of discovered) {
    if (d.keep === false || targets.has(d.channelId)) continue;
    const uploads = await yt.uploadsPlaylist(d.channelId);
    if (uploads) targets.set(d.channelId, { id: d.channelId, title: d.title, uploads });
  }

  // 2. New channels from today's searches, best-performing hit first.
  const known = new Set([...targets.keys(), ...discovered.map((d) => d.channelId), ...(myId ? [myId] : [])]);
  const queries = realQueries(cfg);
  if (queries.length === 0) state.note('research: no searches in config.json ("research.searches")');
  const candidates = new Map<string, { title: string; hit: Video; query: string }>();
  for (const query of queries) {
    for (const hit of await yt.search(query, { shorts: true, maxSeconds: r.maxSeconds })) {
      if (known.has(hit.channelId)) continue;
      const seen = candidates.get(hit.channelId);
      if (!seen || seen.hit.views < hit.views) candidates.set(hit.channelId, { title: hit.channelTitle, hit, query });
    }
  }
  const fresh = [...candidates.entries()]
    .toSorted(([, a], [, b]) => b.hit.views - a.hit.views)
    .slice(0, r.maxDiscover);
  for (const [id, c] of fresh) {
    const uploads = await yt.uploadsPlaylist(id);
    if (uploads)
      targets.set(id, {
        id,
        title: c.title,
        uploads,
        why: `search "${c.query}": "${c.hit.title}" (${num(c.hit.views)} views)`,
      });
  }

  // 3. Each channel's median and its outliers.
  const found: Outlier[] = [];
  const added: DiscoveredChannels = [];
  let lowMedian = 0;
  for (const t of targets.values()) {
    let normal: number | null = null;
    try {
      const shorts = await yt.lastShorts(t.uploads, r.lastN, r.maxSeconds);
      normal = median(shorts.map((v) => v.views));
      if (normal === null || normal < MIN_CHANNEL_MEDIAN) lowMedian++;
      else found.push(...findOutliers(shorts, normal, r.outlierMultiple));
    } catch (e) {
      state.note(`research: ${t.title} skipped: ${message(e)}`);
      if (!t.why) continue;
    }
    if (t.why) {
      const keep = normal !== null && normal >= MIN_CHANNEL_MEDIAN;
      added.push({ channelId: t.id, title: t.title, why: t.why, found: store.today(), keep, median: normal });
    }
  }
  if (added.length > 0) store.discoveredChannels.set([...discovered, ...added]);

  // 4. Drop topics I've made, keep the best 15.
  const { kept, dropped } = dropMadeTopics(found, store.contentMap.get());
  const outliers = rankOutliers(kept);
  state.outliers = outliers;
  state.note(
    `research: ${outliers.length} outliers from ${targets.size} channels ` +
      `(${added.length} new, ${lowMedian} under a median of ${MIN_CHANNEL_MEDIAN}, ${dropped.length} already made)`,
  );
}

/** A config entry, "@handle" or a "UC…" channel id, to a channel to scan. */
async function resolveChannel(yt: ResearchDeps["yt"], ref: string): Promise<Target | null> {
  if (/^UC[\w-]{22}$/.test(ref)) {
    const uploads = await yt.uploadsPlaylist(ref);
    return uploads ? { id: ref, title: ref, uploads } : null;
  }
  const channel = await yt.channelByHandle(ref);
  return channel ? { id: channel.id, title: channel.title, uploads: channel.uploadsPlaylistId } : null;
}
