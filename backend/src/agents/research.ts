// Research agent: my channel's normal, my genre (from my own channel), then outlier Shorts inside that genre only:
// searches from my topic and genre, channels that fit the genre, outliers that fit it.
import { live } from "../lib/live.ts";
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { titleFitSchema, topicLabelsSchema, type Config, type ContentMap, type DiscoveredChannels, type Outlier, type Provider } from "../lib/schemas.ts";
import { ensureGenre, type BuiltGenre } from "./genre.ts";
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

// ---------- Genre guard (S2.6): pure parts ----------

/** At most this many searches per run. */
export const MAX_QUERIES = 8;
/** A channel fits my genre when at least this share of its recent titles does (and enough were labelled). */
export const FIT_SHARE = 0.5;
export const FIT_MIN_LABELLED = 5;
/** Titles sampled per channel for the fit check. */
export const FIT_SAMPLE = 10;
/** New channels checked per run: research.maxDiscover × this, so off-genre search hits don't use up the slots. */
export const DISCOVER_FACTOR = 3;

/**
 * The searches, in order: the owner's topic (itself, then "explained"), my genre's searches, then the owner's own
 * configured searches. Duplicates (any case) dropped, at most MAX_QUERIES.
 */
export function buildQueries(topic: string | undefined, genreSearches: string[], configured: string[]): { query: string; fromTopic: boolean }[] {
  const t = topic?.trim().replace(/\s+/g, " ") ?? "";
  const list = [
    ...(t ? [t, `${t} explained`].map((query) => ({ query, fromTopic: true })) : []),
    ...[...genreSearches, ...configured].map((query) => ({ query: query.trim(), fromTopic: false })),
  ];
  const seen = new Set<string>();
  return list.filter((q) => q.query && !seen.has(q.query.toLowerCase()) && seen.add(q.query.toLowerCase())).slice(0, MAX_QUERIES);
}

/** Each channel's share of sampled titles that fit, from Claude's labels; null when too few were labelled to say. */
export function fitShares(
  samples: Map<string, Video[]>,
  labels: { id: string; fits: boolean }[],
): Map<string, { share: number; labelled: number; fitting: number } | null> {
  const byId = new Map(labels.map((l) => [l.id, l.fits]));
  const out = new Map<string, { share: number; labelled: number; fitting: number } | null>();
  for (const [channelId, videos] of samples) {
    const known = videos.map((v) => byId.get(v.id)).filter((f): f is boolean => f !== undefined);
    const fitting = known.filter(Boolean).length;
    const enough = known.length >= Math.min(FIT_MIN_LABELLED, videos.length) && known.length > 0;
    out.set(channelId, enough ? { share: fitting / known.length, labelled: known.length, fitting } : null);
  }
  return out;
}

export const fits = (f: { share: number; labelled: number } | null | undefined) => !!f && f.share >= FIT_SHARE;

/** Search hits for the owner's topic that beat their (measured, in-genre) channel's normal by `threshold`. */
export function topicOutliers(hits: Video[], normals: Map<string, number>, threshold: number): Outlier[] {
  return hits.flatMap((v) => {
    const normal = normals.get(v.channelId);
    if (!normal || v.views < threshold * normal) return [];
    return [{ id: v.id, url: v.url, title: v.title, channel: v.channelTitle, views: v.views, channelNormal: normal, multiple: multiple(v.views, normal) ?? 0, fromTopic: true }];
  });
}

/** The topic's outliers first (best first), then the rest; one entry per video, at most `max`. */
export function rankWithTopic(outliers: Outlier[], max = MAX_OUTLIERS): Outlier[] {
  const topic = rankOutliers(outliers.filter((o) => o.fromTopic), max);
  const ids = new Set(topic.map((o) => o.id));
  return [...topic, ...rankOutliers(outliers.filter((o) => !o.fromTopic && !ids.has(o.id)), max)].slice(0, max);
}

const genreVars = (g: BuiltGenre) => ({ genre: g.genre, topics: g.topics.join(", "), excluded: g.excluded.join(", ") });

// ---------- The research step ----------

export interface ResearchDeps {
  store: Pick<Store, "cfg" | "channelStats" | "contentMap" | "discoveredChannels" | "today" | "genre" | "storage">;
  yt: Pick<YouTube, "hasKey" | "channelByHandle" | "uploadsPlaylist" | "lastShorts" | "search">;
  ask: typeof ask;
  now?: () => Date;
}

interface Target {
  id: string;
  title: string;
  uploads: string;
  why?: string; // set for channels discovered this run
  chosen?: boolean; // listed by the owner in research.channels: always scanned, never gated
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const num = (n: number) => Math.round(n).toLocaleString("en-US");
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));
const quoted = (t: string) => `"${t.length > 60 ? `${t.slice(0, 59)}…` : t}"`;
const list = (xs: string[], n = 6) => (xs.length > n ? `${xs.slice(0, n).join(", ")}…` : xs.join(", "));

export async function run(state: Run, deps: ResearchDeps = { store: defaultStore, yt: youtube, ask }): Promise<void> {
  const { store, yt } = deps;
  const now = deps.now ?? (() => new Date());
  const cfg = store.cfg();
  const r = cfg.research;
  const cost = (usd: number, ms: number, provider?: Provider) => state.addCost(usd, ms, "research", provider);
  state.outliers = [];

  if (!yt.hasKey()) {
    state.note("research: no YouTube API key (Profile → Connections → YouTube), so no outliers today");
    return;
  }

  // 0. My channel. Research is still useful without it, so a problem here is only noted.
  let myId: string | null = null;
  let myTitles: string[] = [];
  try {
    live(`▸ YouTube: measuring my channel ${cfg.handle}`);
    const mine = await measureMyChannel(deps);
    myId = mine.channelId;
    myTitles = mine.shorts.map((s) => s.title);
    live(`▸ my channel: ${mine.shorts.length} Shorts, normal ${mine.median === null ? "unknown" : `${num(mine.median)} views`}`);
    state.note(`research: my normal ${mine.median === null ? "unknown (no Shorts yet)" : `${num(mine.median)} views`}`);
  } catch (e) {
    state.note(`research: my channel skipped: ${message(e)}`);
  }

  // 1. My genre, from my own channel: everything below stays inside it.
  const { genre, built } = await ensureGenre({ store, ask: deps.ask, now }, myTitles, cost);
  live(`▸ your genre${built ? " (worked out again)" : ""}: ${genre.genre}`);
  live(`· covers: ${list(genre.topics)}`);
  live(`· not: ${list(genre.excluded)}`);

  // 2. Channels: the ones I chose, then discovered ones that are still kept.
  const discovered = store.discoveredChannels.get();
  const targets = new Map<string, Target>();
  for (const ref of r.channels) {
    try {
      live(`▸ YouTube: looking up channel ${ref}`);
      const target = await resolveChannel(yt, ref);
      if (target) targets.set(target.id, { ...target, chosen: true });
      else state.note(`research: channel ${ref} from config not found`);
    } catch (e) {
      state.note(`research: channel ${ref} skipped: ${message(e)}`);
    }
  }
  for (const d of discovered) {
    // Dropped channels stay dropped, except ones dropped for an older genre: those are checked again.
    const genreChanged = d.fit !== undefined && d.fit.genreHash !== genre.genreHash;
    if ((d.keep === false && !genreChanged) || targets.has(d.channelId)) continue;
    const uploads = await yt.uploadsPlaylist(d.channelId);
    if (uploads) targets.set(d.channelId, { id: d.channelId, title: d.title, uploads });
  }

  // 3. Searches from my topic and my genre, recent Shorts only; new channels from them, topic hits first.
  const known = new Set([...targets.keys(), ...discovered.map((d) => d.channelId), ...(myId ? [myId] : [])]);
  const queries = buildQueries(typeof state.requestedTopic === "string" ? state.requestedTopic : undefined, genre.searches, realQueries(cfg));
  const publishedAfter = new Date(now().getTime() - r.recentDays * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
  const candidates = new Map<string, { title: string; hit: Video; query: string; fromTopic: boolean }>();
  const topicHits: Video[] = [];
  for (const { query, fromTopic } of queries) {
    live(`🔎 YouTube search ${quoted(query)}${fromTopic ? " (your topic)" : ""}`);
    const hits = (await yt.search(query, { shorts: true, maxSeconds: r.maxSeconds, publishedAfter })).filter((h) => h.channelId !== myId);
    const top = hits.toSorted((a, b) => b.views - a.views)[0];
    live(`▸ ${hits.length} Shorts from the last ${r.recentDays} days${top ? `, best ${quoted(top.title)} ${short(top.views)} views` : ""}`);
    if (fromTopic) topicHits.push(...hits);
    for (const hit of hits) {
      if (known.has(hit.channelId)) continue;
      const seen = candidates.get(hit.channelId);
      if (!seen || (!seen.fromTopic && fromTopic) || (seen.fromTopic === fromTopic && seen.hit.views < hit.views))
        candidates.set(hit.channelId, { title: hit.channelTitle, hit, query, fromTopic });
    }
  }
  const fresh = [...candidates.entries()]
    .toSorted(([, a], [, b]) => Number(b.fromTopic) - Number(a.fromTopic) || b.hit.views - a.hit.views)
    .slice(0, r.maxDiscover * DISCOVER_FACTOR);
  for (const [id, c] of fresh) {
    live(`▸ new channel ${c.title} (from ${quoted(c.query)})`);
    const uploads = await yt.uploadsPlaylist(id);
    if (uploads) targets.set(id, { id, title: c.title, uploads, why: `search "${c.query}": "${c.hit.title}" (${num(c.hit.views)} views)` });
  }

  // 4. Each channel's recent Shorts (one read, used for the fit check and the outliers).
  const shortsOf = new Map<string, Video[]>();
  for (const t of targets.values()) {
    try {
      live(`▸ YouTube: reading ${t.title}'s last ${r.lastN} Shorts`);
      shortsOf.set(t.id, await yt.lastShorts(t.uploads, r.lastN, r.maxSeconds));
    } catch (e) {
      state.note(`research: ${t.title} skipped: ${message(e)}`);
    }
  }

  // 5. Genre fit: new channels, and kept ones not yet checked against this genre. One Claude call; the maths in code.
  const today = store.today();
  const fitOf = new Map(discovered.map((d) => [d.channelId, d.fit?.genreHash === genre.genreHash ? d.fit : undefined]));
  const toCheck = [...targets.values()].filter((t) => !t.chosen && shortsOf.has(t.id) && !fitOf.get(t.id));
  const decided = new Map<string, { share: number; labelled: number; fitting: number } | null>();
  if (toCheck.length > 0) {
    const samples = new Map(toCheck.map((t) => [t.id, (shortsOf.get(t.id) ?? []).slice(0, FIT_SAMPLE)]));
    const lines = toCheck.flatMap((t) => (samples.get(t.id) ?? []).map((v) => `${v.id} | ${t.title} | ${v.title}`.replace(/[\r\n]+/g, " ")));
    if (lines.length > 0) {
      const { data, usage } = await deps.ask(prompt("channelfit", { ...genreVars(genre), titles: lines.join("\n") }), titleFitSchema, {
        model: cfg.models.research,
        label: `checking ${toCheck.length} channel${toCheck.length === 1 ? "" : "s"} fit your genre`,
      });
      cost(usage.usd, usage.ms, usage.provider);
      for (const [id, f] of fitShares(samples, data.labels)) decided.set(id, f);
    }
  }
  const offGenre = new Set<string>();
  for (const t of targets.values()) {
    if (t.chosen) continue; // the owner picked it
    if (!decided.has(t.id)) {
      const before = fitOf.get(t.id); // checked on an earlier run against this genre
      if (before && !fits(before)) offGenre.add(t.id);
      continue;
    }
    const f = decided.get(t.id);
    if (!f) {
      offGenre.add(t.id); // too few titles to tell: not used today, checked again next run
      live(`· ${t.title}: too few titles labelled to tell its genre, skipped today, checked again next run`);
    } else if (fits(f)) live(`▸ ${t.title}: fits your genre (${f.fitting}/${f.labelled} titles)`);
    else {
      offGenre.add(t.id);
      live(`✗ ${t.title}: not your genre (${f.fitting}/${f.labelled} titles fit), won't scan it again`);
    }
  }

  // 6. Each in-genre channel's normal and its outliers; my topic's hits against their channel's normal.
  const found: Outlier[] = [];
  const added: DiscoveredChannels = [];
  const normals = new Map<string, number>();
  let lowMedian = 0;
  for (const t of targets.values()) {
    const shorts = shortsOf.get(t.id);
    const normal = shorts ? median(shorts.map((v) => v.views)) : null;
    const inGenre = !offGenre.has(t.id);
    if (shorts && inGenre) {
      if (normal === null || normal < MIN_CHANNEL_MEDIAN) {
        lowMedian++;
        live(`· ${t.title}: normal ${normal === null ? "unknown" : num(normal)} views, too small to compare`);
      } else {
        normals.set(t.id, normal);
        // The normal is from all its recent Shorts; outliers only from the last recentDays (trending means recent).
        const hits = findOutliers(shorts.filter((v) => v.publishedAt >= publishedAfter), normal, r.outlierMultiple);
        found.push(...hits);
        live(`▸ ${t.title}: ${shorts.length} Shorts, normal ${num(normal)} views, ${hits.length} outlier${hits.length === 1 ? "" : "s"}`);
        for (const o of rankOutliers(hits, 3)) live(`★ outlier ${quoted(o.title)} ${short(o.views)} views (${o.multiple.toFixed(1)}×)`);
      }
    }
    const f = decided.get(t.id);
    if (t.why && shorts) {
      // Undecided (f null: too few titles labelled) is kept without a fit, so the next run checks it again;
      // only a channel that failed the check is dropped for this genre.
      const keep = normal !== null && normal >= MIN_CHANNEL_MEDIAN && (!f || fits(f));
      added.push({ channelId: t.id, title: t.title, why: t.why, found: today, keep, median: normal, ...(f ? { fit: { share: f.share, labelled: f.labelled, checked: today, genreHash: genre.genreHash } } : {}) });
    }
  }
  const forTopic = topicOutliers(topicHits, normals, r.outlierMultiple);
  for (const o of rankOutliers(forTopic, 3)) live(`★ your topic: ${quoted(o.title)} ${short(o.views)} views (${o.multiple.toFixed(1)}×)`);
  found.push(...forTopic);

  // Kept channels: save their fit (an off-genre one is never scanned again); then the new ones.
  const updated = discovered.map((d) => {
    const f = decided.get(d.channelId);
    if (!f) return d;
    const fit = { share: f.share, labelled: f.labelled, checked: today, genreHash: genre.genreHash };
    if (!fits(f)) return { ...d, fit, keep: false };
    // In the genre: kept, unless its normal is too small to compare (as when it was found).
    return { ...d, fit, keep: d.median === undefined || d.median === null ? d.keep : d.median >= MIN_CHANNEL_MEDIAN };
  });
  if (added.length > 0 || decided.size > 0) store.discoveredChannels.set([...updated, ...added]);

  // 7. Drop topics I've made, then outliers outside my genre (one Claude call), and keep the best 15, my topic's first.
  const { kept, dropped } = dropMadeTopics(found, store.contentMap.get());
  if (dropped.length) live(`· skipped ${dropped.length} outlier${dropped.length === 1 ? "" : "s"} on topics I've already made`);
  const toLabel = rankWithTopic(kept, MAX_CHECKED);
  let onTopic = toLabel;
  let offTopic: OffTopic[] = [];
  if (toLabel.length > 0) {
    const { data, usage } = await deps.ask(
      prompt("offtopic", { ...genreVars(genre), outliers: outlierLines(toLabel) }),
      topicLabelsSchema,
      { model: cfg.models.research, label: `checking ${toLabel.length} outliers are in your genre` },
    );
    cost(usage.usd, usage.ms, usage.provider);
    const labelled = applyTopicLabels(toLabel, data.labels);
    ({ onTopic, offTopic } = labelled);
    if (labelled.unlabelled > 0) state.note(`research: ${labelled.unlabelled} outliers got no topic label and were kept`);
  }
  const outliers = rankWithTopic(onTopic);
  state.outliers = outliers;
  state.offTopic = offTopic;
  state.genre = genre.genre;
  const topicCount = outliers.filter((o) => o.fromTopic).length;
  state.note(
    `research: ${outliers.length} outliers from ${targets.size - offGenre.size} channels ` +
      `(${added.length} new, ${lowMedian} under a median of ${MIN_CHANNEL_MEDIAN}, ` +
      `${dropped.length} already made, ${offTopic.length} off-topic, ${offGenre.size} channels off-genre` +
      `${topicCount ? `, ${topicCount} for your topic` : ""}); genre: ${genre.genre}`,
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
