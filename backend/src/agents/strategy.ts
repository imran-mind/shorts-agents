// Strategy agent: picks today's topic from the content map (or invents one) and marks it "today".
import { briefText } from "../lib/brief.ts";
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import {
  researchBriefSavedSchema,
  strategySchema,
  type ChannelStats,
  type ContentMap,
  type Lessons,
  type Strategy,
} from "../lib/schemas.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { normalise, sameTopic } from "../lib/text.ts";

// ---------- Seed: my posted Shorts become "made" ----------

/**
 * Adds each of my Shorts in channel-stats.json to the content map as "made" (once per video).
 * Returns how many were added.
 */
export function seedMadeTopics(store: Pick<Store, "channelStats" | "contentMap" | "today">): number {
  const stats = store.channelStats.get();
  if (!stats) return 0;
  const map = store.contentMap.get();
  const known = new Set(map.flatMap((t) => (typeof t.videoId === "string" ? [t.videoId] : [])));
  let added = 0;
  for (const short of stats.shorts) {
    if (known.has(short.id)) continue;
    map.push({
      topic: short.title,
      status: "made",
      videoId: short.id,
      proof: `my Short https://www.youtube.com/shorts/${short.id} (${short.views} views)`,
      added: store.today(),
    });
    added++;
  }
  if (added > 0) store.contentMap.set(map);
  return added;
}

// ---------- Prompt inputs (pure) ----------

export function performanceSummary(stats: ChannelStats): string {
  if (!stats || stats.median === null || stats.shorts.length === 0)
    return "No history yet: this is a new channel, so pick a topic the audience cares about.";
  const ranked = stats.shorts.filter((s) => s.multiple !== null).toSorted((a, b) => (b.multiple ?? 0) - (a.multiple ?? 0));
  const line = (s: (typeof ranked)[number]) => `- ${s.multiple}× (${s.views} views): ${s.title}`;
  return [
    `Our normal is ${Math.round(stats.median)} views (median of our newest ${String(stats.basedOn ?? stats.shorts.length)} Shorts).`,
    "Our best recent Shorts:",
    ...ranked.slice(0, 3).map(line),
    "Our weakest recent Shorts:",
    ...ranked.slice(-3).toReversed().map(line),
  ].join("\n");
}

const list = (lines: string[], none: string) => (lines.length ? lines.join("\n") : none);

export const lessonLines = (lessons: Lessons) =>
  list(lessons.map((l) => `- ${l.lesson} (from ${l.from})`), "(none yet)");

/** Topics that may be picked: proven and remix. */
export const provenLines = (map: ContentMap) =>
  list(
    map.filter((t) => t.status === "proven" || t.status === "remix").map((t) => `- ${t.topic} — ${t.proof ?? t.status}`),
    "(none yet)",
  );

/** Topics that must not be repeated: made, and topics another run picked today. */
export const madeLines = (map: ContentMap, runId: string) =>
  list(
    map.filter((t) => t.status === "made" || (t.status === "today" && t.run !== runId)).map((t) => `- ${t.topic}`),
    "(nothing yet)",
  );

/** True when the topic is something I've already made. */
export const isMade = (map: ContentMap, topic: string) =>
  map.some((t) => t.status === "made" && sameTopic(t.topic, topic));

/**
 * Marks the chosen topic "today" for this run. Any other topic marked "today" goes back to
 * what it was. A topic not in the map is added as an invented one.
 */
export function markToday(map: ContentMap, choice: Strategy, runId: string, today: string): ContentMap {
  const next: ContentMap = map.map((t) => {
    if (t.status !== "today") return t;
    const { run: _run, was, ...rest } = t;
    return { ...rest, status: was ?? "proven" };
  });
  const pickable = (t: ContentMap[number]) => t.status !== "made";
  const exact = next.findIndex((t) => pickable(t) && normalise(t.topic) === normalise(choice.topic));
  const index = exact >= 0 ? exact : next.findIndex((t) => pickable(t) && sameTopic(t.topic, choice.topic));
  const found = next[index];
  if (found) next[index] = { ...found, status: "today", was: found.status, run: runId };
  else next.push({ topic: choice.topic, status: "today", was: "idea", run: runId, proof: "invented by strategy", added: today });
  return next;
}

/**
 * Marks this run's topic "made" by the episode once it's published (or packed). Idempotent: an
 * entry already made by the episode stays as it is; a topic missing from the map is added.
 */
export function markMade(map: ContentMap, runId: string, topic: string | undefined, episode: string, today: string): ContentMap {
  if (map.some((t) => t.status === "made" && t.episode === episode)) return map;
  const index = map.findIndex((t) => t.status === "today" && t.run === runId);
  const fallback = index >= 0 ? index : topic ? map.findIndex((t) => t.status !== "made" && sameTopic(t.topic, topic)) : -1;
  const found = map[fallback];
  if (found) {
    const { run: _run, was: _was, ...rest } = found;
    return map.map((t, i) => (i === fallback ? { ...rest, status: "made" as const, episode } : t));
  }
  return topic ? [...map, { topic, status: "made", episode, added: today }] : map;
}

// ---------- The strategy step ----------

/** `run --new --topic "..."`: the owner's topic for this run, as a prompt line (empty when none). */
export function requestLine(topic: unknown): string {
  return typeof topic === "string" && topic.trim()
    ? `The owner asked for this topic today: "${topic.trim()}". Use exactly this topic (even if it is in "Already made"); choose the best angle and twist for it, following the lessons.`
    : "";
}

/** S40.2: the run's research brief (null for older runs and when the web research failed). */
export const briefOf = (state: object) => {
  const parsed = researchBriefSavedSchema.safeParse((state as { research?: unknown }).research);
  return parsed.success ? parsed.data : null;
};

/** S40.2: the brief as the strategy prompt's {{research}} block. */
export function researchLine(brief: ReturnType<typeof briefOf>, trendTopic: string | undefined): string {
  if (!brief) return "(no web research for this run: use what you know, and claim nothing you are unsure of)";
  return [
    trendTopic ? `The research picked today's topic from fresh news in our genre: "${trendTopic}". Use exactly this topic.` : "",
    briefText(brief),
  ].filter(Boolean).join("\n");
}

export interface StrategyDeps {
  store: Pick<Store, "cfg" | "channelStats" | "contentMap" | "lessons" | "today">;
  ask: typeof ask;
}

export async function run(state: Run, deps: StrategyDeps = { store: defaultStore, ask }): Promise<void> {
  const { store } = deps;
  const seeded = seedMadeTopics(store);
  if (seeded > 0) state.note(`strategy: added ${seeded} of my Shorts to the content map as made`);

  const map = store.contentMap.get();
  const brief = briefOf(state);
  const asked = typeof state.requestedTopic === "string" && state.requestedTopic.trim() ? state.requestedTopic : undefined;
  // S40.2: with no topic asked for, the research's trend pick is the topic.
  const trendTopic = !asked && brief?.mode === "trend" ? brief.topic : undefined;
  const vars = {
    research: researchLine(brief, trendTopic),
    performance: performanceSummary(store.channelStats.get()),
    lessons: lessonLines(store.lessons.get()),
    proven: provenLines(map),
    made: madeLines(map, state.date),
    request: requestLine(state.requestedTopic),
  };

  let choice: Strategy | undefined;
  let retry = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { data, usage } = await deps.ask(prompt("strategy", { ...vars, retry }), strategySchema, {
      model: store.cfg().models.text,
      label: retry ? "picking the topic again" : "picking the topic and angle",
    });
    state.addCost(usage.usd, usage.ms, "strategy", usage);
    const requested = asked ?? trendTopic;
    if (requested) {
      // The owner named the topic (or the research picked it): keep its words; the model only chooses the angle and twist.
      choice = { ...data, topic: requested, fromMap: map.some((t) => (t.status === "proven" || t.status === "remix") && sameTopic(t.topic, requested)) };
      break;
    }
    if (!isMade(map, data.topic)) {
      choice = data;
      break;
    }
    retry = `Your previous pick, "${data.topic}", repeats a topic in "Already made". Pick a different topic.`;
    state.note(`strategy: "${data.topic}" was already made, asking again`);
  }
  if (!choice) throw new Error("Strategy picked an already-made topic twice: check the content map and prompts/strategy.md");

  store.contentMap.set(markToday(map, choice, state.date, store.today()));
  state.topic = choice;
  state.note(`strategy: "${choice.topic}" ${choice.fromMap ? "(proven)" : "(new idea)"} — twist: ${choice.twist} — takeaway: ${choice.takeaway}`);
}
