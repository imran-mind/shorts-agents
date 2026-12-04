// Research agent: my channel's normal, then outlier Shorts in the niche.
import { live } from "../lib/live.ts";
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { topicLabelsSchema, type Config, type ContentMap, type DiscoveredChannels, type Outlier } from "../lib/schemas.ts";
import { median, multiple } from "../lib/stats.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { matchesTopic } from "../lib/text.ts";
import { youtube, type Video, type YouTube } from "../lib/youtube.ts";

const MAX_OUTLIERS = 15;
const MIN_CHANNEL_MEDIAN = 50;
/** How many of the best candidates the off-topic check looks at, to keep the prompt small. */
const MAX_CHECKED = 40;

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

export interface OffTopic {
  id: string;
  title: string;
  channel: string;
  note: string;
}

/**
 * Applies Claude's labels. An outlier without a label is kept (and counted), so a
 * sloppy answer can't silently empty the list.
 */
export function applyTopicLabels(
  outliers: Outlier[],
  labels: { id: string; onTopic: boolean; note: string }[],
): { onTopic: Outlier[]; offTopic: OffTopic[]; unlabelled: number } {
  const byId = new Map(labels.map((l) => [l.id, l]));
  const onTopic: Outlier[] = [];
  const offTopic: OffTopic[] = [];
  let unlabelled = 0;
  for (const o of outliers) {
    const label = byId.get(o.id);
    if (!label) unlabelled++;
    if (label && !label.onTopic) offTopic.push({ id: o.id, title: o.title, channel: o.channel, note: label.note });
    else onTopic.push(o);
  }
  return { onTopic, offTopic, unlabelled };
}

/** One line per outlier for the prompt; "|" and line breaks in titles can't break the format. */
export const outlierLines = (outliers: Outlier[]) =>
  outliers.map((o) => `${o.id} | ${o.channel} | ${o.title}`.replace(/[\r\n]+/g, " ")).join("\n");

/** Search queries that are real (the config template has "..."). */
export const realQueries = (cfg: Config) => cfg.research.searches.map((q) => q.trim()).filter((q) => q && q !== "...");

// ---------- The research step ----------

export interface ResearchDeps {
  store: Pick<Store, "cfg" | "channelStats" | "contentMap" | "discoveredChannels" | "today">;
  yt: Pick<YouTube, "hasKey" | "channelByHandle" | "uploadsPlaylist" | "lastShorts" | "search">;
  ask: typeof ask;
}

interface Target {
  id: string;
  title: string;
  uploads: string;
  why?: string; // set for channels discovered this run
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const num = (n: number) => Math.round(n).toLocaleString("en-US");
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));
const quoted = (t: string) => `"${t.length > 60 ? `${t.slice(0, 59)}…` : t}"`;

export async function run(state: Run, deps: ResearchDeps = { store: defaultStore, yt: youtube, ask }): Promise<void> {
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
    live(`▸ YouTube: measuring my channel ${cfg.handle}`);
    const mine = await measureMyChannel(deps);
    live(`▸ my channel: ${mine.shorts.length} Shorts, normal ${mine.median === null ? "unknown" : `${num(mine.median)} views`}`);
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
      live(`▸ YouTube: looking up channel ${ref}`);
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
    live(`🔎 YouTube search ${quoted(query)}`);
    const hits = await yt.search(query, { shorts: true, maxSeconds: r.maxSeconds });
    const top = hits.toSorted((a, b) => b.views - a.views)[0];
    live(`▸ ${hits.length} Shorts${top ? `, best ${quoted(top.title)} ${short(top.views)} views` : ""}`);
    for (const hit of hits) {
      if (known.has(hit.channelId)) continue;
      const seen = candidates.get(hit.channelId);
      if (!seen || seen.hit.views < hit.views) candidates.set(hit.channelId, { title: hit.channelTitle, hit, query });
    }
  }
  const fresh = [...candidates.entries()]
    .toSorted(([, a], [, b]) => b.hit.views - a.hit.views)
    .slice(0, r.maxDiscover);
  for (const [id, c] of fresh) {
    live(`▸ new channel ${c.title} (from ${quoted(c.query)})`);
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
      live(`▸ YouTube: reading ${t.title}'s last ${r.lastN} Shorts`);
      const shorts = await yt.lastShorts(t.uploads, r.lastN, r.maxSeconds);
      normal = median(shorts.map((v) => v.views));
      if (normal === null || normal < MIN_CHANNEL_MEDIAN) {
        lowMedian++;
        live(`· ${t.title}: normal ${normal === null ? "unknown" : num(normal)} views, too small to compare`);
      } else {
        const hits = findOutliers(shorts, normal, r.outlierMultiple);
        found.push(...hits);
        live(`▸ ${t.title}: ${shorts.length} Shorts, normal ${num(normal)} views, ${hits.length} outlier${hits.length === 1 ? "" : "s"}`);
        for (const o of rankOutliers(hits, 3)) live(`★ outlier ${quoted(o.title)} ${short(o.views)} views (${o.multiple.toFixed(1)}×)`);
      }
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

  // 4. Drop topics I've made, then off-topic ones (one Claude call), and keep the best 15.
  const { kept, dropped } = dropMadeTopics(found, store.contentMap.get());
  if (dropped.length) live(`· skipped ${dropped.length} outlier${dropped.length === 1 ? "" : "s"} on topics I've already made`);
  const toCheck = rankOutliers(kept, MAX_CHECKED);
  let onTopic = toCheck;
  let offTopic: OffTopic[] = [];
  if (toCheck.length > 0) {
    const { data, usage } = await deps.ask(
      prompt("offtopic", { outliers: outlierLines(toCheck) }),
      topicLabelsSchema,
      { model: cfg.models.research, label: `checking ${toCheck.length} outliers are on topic` },
    );
    state.addCost(usage.usd, usage.ms, "research");
    const labelled = applyTopicLabels(toCheck, data.labels);
    ({ onTopic, offTopic } = labelled);
    if (labelled.unlabelled > 0) state.note(`research: ${labelled.unlabelled} outliers got no topic label and were kept`);
  }
  const outliers = rankOutliers(onTopic);
  state.outliers = outliers;
  state.offTopic = offTopic;
  state.note(
    `research: ${outliers.length} outliers from ${targets.size} channels ` +
      `(${added.length} new, ${lowMedian} under a median of ${MIN_CHANNEL_MEDIAN}, ` +
      `${dropped.length} already made, ${offTopic.length} off-topic)`,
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
