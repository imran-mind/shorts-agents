// Research agent: my channel's normal and my genre (from my own channel, S40.1), then the web research brief (S40.2):
// one AI call with the provider's own web search, cleaned and ranked in code (lib/brief.ts). With no topic asked for
// it runs in trend mode: it finds fresh news in my genre, picks the topic and researches it in the same call.
// It never searches YouTube, discovers channels or looks for other creators' outliers.
import { cleanBrief } from "../lib/brief.ts";
import { researchWeb } from "../lib/features.ts";
import { live } from "../lib/live.ts";
import { ask, ClaudeError } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { researchBriefSchema, type CostWho, type ResearchBrief } from "../lib/schemas.ts";
import { ensureGenre, type BuiltGenre } from "./genre.ts";
import { madeLines } from "./strategy.ts";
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

// ---------- The web research brief (S40.2) ----------

/** The prompt's task: research the asked topic, or (trend mode) find fresh news in the genre and pick one. */
export function researchTask(topic: string | undefined, genre: Pick<BuiltGenre, "topics">, made: string, freshDays: number) {
  if (topic)
    return {
      task: `The topic: "${topic}". Research exactly this topic.`,
      why_now: '"" (the topic was given).',
    };
  return {
    task: [
      "No topic was given: you pick it (trend mode).",
      `First make 1 or 2 searches for news or fresh developments of the last ${freshDays} days inside the genre`,
      `(its subjects: ${genre.topics.join(", ") || "see the genre"}). Pick the one development this channel's audience would`,
      'care about most, squarely inside the genre and not in "Already made" below, even in other words. Then research it.',
      "",
      "Already made (never pick these):",
      made,
    ].join("\n"),
    why_now: "one sentence: why this topic now (the fresh development and its date).",
  };
}

export interface BriefDeps {
  store: Pick<Store, "cfg" | "contentMap">;
  ask: typeof ask;
  now: () => Date;
}

/**
 * One web research call (at most `research.web.maxSearches` searches, features.yml) on the cheap text model, then the
 * clean-up in code. Returns null when the call fails: the run goes on as before, on the AI's own knowledge.
 */
export async function webBrief(state: Run, genre: BuiltGenre, deps: BriefDeps, cost: (usd: number, ms: number, who?: CostWho) => void): Promise<ResearchBrief | null> {
  const { maxSearches, freshDays } = researchWeb();
  const asked = typeof state.requestedTopic === "string" && state.requestedTopic.trim() ? state.requestedTopic.trim() : undefined;
  const mode = asked ? "topic" : "trend";
  const now = deps.now();
  live(asked ? `▸ web research: "${asked}" (up to ${maxSearches} searches)` : `▸ web research: finding fresh news in ${genre.genre}`);
  try {
    const { data, usage } = await deps.ask(
      prompt("research", {
        genre: genre.genre,
        ...researchTask(asked, genre, madeLines(deps.store.contentMap.get(), state.date), freshDays),
        max_searches: maxSearches,
        today: now.toISOString().slice(0, 10),
      }),
      researchBriefSchema,
      { model: deps.store.cfg().models.text, tools: ["WebSearch", "WebFetch"], label: asked ? "researching the topic on the web" : "finding a fresh topic and researching it" },
    );
    cost(usage.usd, usage.ms, usage);
    // The asked topic stays in the creator's words.
    return cleanBrief(asked ? { ...data, topic: asked } : data, { mode, now, freshDays });
  } catch (e) {
    if (e instanceof ClaudeError) cost(e.usage.usd, e.usage.ms, e.usage);
    state.note(`research: web research failed (${message(e)}); the script relies on the AI's own knowledge`);
    return null;
  }
}

export interface ResearchDeps {
  store: Pick<Store, "cfg" | "channelStats" | "today" | "genre" | "storage" | "contentMap">;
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

  // 3. The web research brief (S40.2).
  const brief = await webBrief(state, genre, { store, ask: deps.ask, now }, cost);
  if (!brief) return;
  state.research = brief;
  live(`▸ brief: ${brief.facts.length} sourced facts, ${brief.sources.length} sources, confidence ${brief.confidence}`);
  state.note(
    `research: ${brief.mode === "trend" ? `picked "${brief.topic}" (${brief.whyNow || "fresh in your genre"})` : `"${brief.topic}"`}: ` +
      `${brief.facts.length} sourced facts from ${brief.sources.length} sources, confidence ${brief.confidence}` +
      (brief.confidence === "low" ? " (the script stays general)" : "") +
      (brief.fresh ? "" : `; ${brief.facts.filter((f) => f.dated).length} dated fact(s)`) +
      (brief.dropped.facts || brief.dropped.sources ? `; dropped ${brief.dropped.facts} unsourced fact(s), ${brief.dropped.sources} source(s)` : ""),
  );
}
