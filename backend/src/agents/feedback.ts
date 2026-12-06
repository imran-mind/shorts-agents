// Acting on day-3 verdicts (run by `tick` after analytics): a hit gets 3 remix hooks, a flop one lesson.
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { lessonSchema, remixSchema, type HookBank, type LessonOutput, type Posted, type Remix } from "../lib/schemas.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { telegramFromEnv, type Telegram } from "../lib/telegram.ts";
import { normalise } from "../lib/text.ts";
import { runForEpisode } from "../tick.ts";

type Entry = Posted[number];

export interface FeedbackDeps {
  store: Pick<Store, "cfg" | "posted" | "hookBank" | "contentMap" | "lessons" | "allRuns" | "runState" | "today">;
  ask: typeof ask;
  tg: () => Telegram;
}

/** Problems with remix hooks, checked in code. Empty = fine. */
export function checkRemix(hooks: Remix["hooks"], hit: string | undefined, bank: HookBank): string[] {
  const problems: string[] = [];
  if (new Set(hooks.map((h) => h.type)).size !== hooks.length) problems.push("the 3 hooks must have 3 different types");
  const known = new Set([...bank.map((b) => normalise(b.hook)), ...(hit ? [normalise(hit)] : [])]);
  hooks.forEach((h, i) => {
    const words = h.hook.trim().split(/\s+/).length;
    if (words > 18) problems.push(`hook ${i + 1} has ${words} words (max 18)`);
    if (/\[[^\]]*\]/.test(h.hook)) problems.push(`hook ${i + 1} still has a [slot]: write the full line`);
    if (known.has(normalise(h.hook))) problems.push(`hook ${i + 1} repeats a hook we already have`);
  });
  return problems;
}

const runOf = (store: FeedbackDeps["store"], episode: string): Run | undefined => runForEpisode(store, episode);

/** A hit: 3 new hooks into the hook bank (source "OUR HIT") and a `remix` topic in the content map. */
export async function remix(entry: Entry, deps: FeedbackDeps): Promise<string> {
  const { store } = deps;
  const v = entry.verdict;
  if (v?.kind !== "hit") throw new Error(`${entry.episode} isn't a hit`);
  const run = runOf(store, entry.episode);
  const strategy = run?.topic as { topic?: string; twist?: string } | undefined;
  const topic = entry.topic ?? strategy?.topic ?? entry.title;
  const bank = store.hookBank.get();
  const base = prompt("remix", {
    episode: entry.episode,
    multiple: v.multiple ?? "?",
    day: v.day,
    title: entry.title,
    topic,
    hook: entry.hook ?? "(unknown)",
    hook_type: entry.hookType ?? "(unknown)",
    twist: strategy?.twist ?? "(not recorded)",
    recent_hooks: bank.length ? bank.toReversed().slice(0, 40).map((h) => `- (${h.type}) ${h.hook}`).join("\n") : "(none yet)",
  });

  let hooks: Remix["hooks"] = [];
  let problems: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const retry = problems.length ? `\n\nYour last answer had these problems; fix them:\n${problems.map((p) => `- ${p}`).join("\n")}` : "";
    const { data, usage } = await deps.ask(base + retry, remixSchema, { model: store.cfg().models.text, label: `writing remix hooks for ${entry.episode}` });
    run?.addCost(usage.usd, usage.ms, "remix", usage.provider);
    hooks = data.hooks;
    problems = checkRemix(hooks, entry.hook, bank);
    if (!problems.length) break;
  }
  if (problems.length) throw new Error(`remix hooks for ${entry.episode} still break the rules: ${problems.join("; ")}`);

  const today = store.today();
  store.hookBank.set([
    ...bank,
    ...hooks.map((h) => ({ hook: h.hook, type: h.type, source: "OUR HIT", sourceId: entry.youtubeId, topic, views: v.views, multiple: v.multiple ?? undefined, added: today })),
  ]);
  store.contentMap.set([...store.contentMap.get(), { topic, status: "remix", proof: `our hit ${entry.episode}: ${v.multiple}× my normal at day ${v.day}`, episode: entry.episode, added: today }]);
  run?.note(`remix: ${entry.episode} is a hit (${v.multiple}×): 3 remix hooks added, topic queued as remix`);
  run?.save();
  return `Day-${v.day} results: ${entry.episode} is a hit\n${v.multiple}× your normal views. I queued a remake with 3 new hooks:\n${hooks.map((h) => `• (${h.type}) ${h.hook}`).join("\n")}`;
}

/**
 * Follows up every verdict once: hit → remix, flop → lesson, normal → a short message.
 * A failed follow-up is retried on the next tick. Returns lines for the console.
 */
export async function followUp(deps: FeedbackDeps = { store: defaultStore, ask, tg: () => telegramFromEnv() }): Promise<string[]> {
  const { store } = deps;
  const lines: string[] = [];
  for (const entry of store.posted.get()) {
    const v = entry.verdict;
    if (!v || entry.followedUp) continue;
    let message: string;
    try {
      if (v.kind === "hit") message = await remix(entry, deps);
      else if (v.kind === "flop") message = await flopLesson(entry, deps);
      else message = `Day-${v.day} results: ${entry.episode} did ${v.kind === "normal" ? `normal (${v.multiple}× your normal views)` : "fine, but there's no history to compare it with yet"}.`;
    } catch (e) {
      lines.push(`feedback: ${entry.episode}: ${e instanceof Error ? e.message : e} (will retry)`);
      continue;
    }
    store.posted.set(store.posted.get().map((p) => (p.episode === entry.episode ? { ...p, followedUp: true } : p)));
    lines.push(`feedback: ${message.split("\n").slice(0, 2).join(" · ")}`);
    const tg = deps.tg();
    if (tg.configured()) await tg.notify(message).catch((e: unknown) => lines.push(`feedback: Telegram send failed (${e instanceof Error ? e.message : e})`));
  }
  return lines;
}

/** One line about a posted video for the lesson prompt: what it was and how it did. */
export function videoLine(p: Entry): string {
  const v = p.verdict;
  const snap = (p.stats ?? []).find((x) => x.day === v?.day);
  const parts = [
    `${p.episode} "${p.title}"`,
    v ? `${v.kind}${v.multiple === null ? "" : ` ${v.multiple}×`}` : "no verdict yet",
    p.topic && `topic: ${p.topic}`,
    p.hook && `opening: "${p.hook}" (${p.hookType ?? "?"})`,
    p.style && `style: ${p.style}`,
    snap?.averageViewPercentage !== undefined && `avg viewed: ${snap.averageViewPercentage}%`,
    snap && `day-${snap.day} views: ${snap.views}`,
  ];
  return parts.filter(Boolean).join(" · ");
}

/** Problems with a lesson, checked in code. */
export function checkLesson(out: LessonOutput, count: number): string[] {
  const problems: string[] = [];
  const words = out.lesson.trim().split(/\s+/).length;
  if (words > 30) problems.push(`the lesson has ${words} words (max 30)`);
  if (words < 5) problems.push("the lesson is too short to be specific");
  if (out.action === "refine" && (out.refines === null || out.refines > count)) problems.push(`"refines" must be the number of an existing lesson (1-${count})`);
  if (out.action === "add" && out.refines !== null) problems.push(`"refines" must be null when action is "add"`);
  return problems;
}

/** A flop: one specific, testable lesson, added or sharpening an existing one. */
export async function flopLesson(entry: Entry, deps: FeedbackDeps): Promise<string> {
  const { store } = deps;
  const v = entry.verdict;
  if (v?.kind !== "flop") throw new Error(`${entry.episode} isn't a flop`);
  const run = runOf(store, entry.episode);
  const lessons = store.lessons.get();
  const others = store.posted
    .get()
    .filter((p) => p.episode !== entry.episode && p.verdict)
    .sort((a, b) => Date.parse(b.postAt ?? "") - Date.parse(a.postAt ?? ""))
    .slice(0, 10);
  const base = prompt("lesson", {
    flop: videoLine(entry),
    others: others.length ? others.map((p) => `- ${videoLine(p)}`).join("\n") : "(none yet)",
    lessons: lessons.length ? lessons.map((l, i) => `${i + 1}. ${l.lesson}`).join("\n") : "(none yet)",
  });
  let out: LessonOutput | undefined;
  let problems: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const retry = problems.length ? `\n\nYour last answer had these problems; fix them:\n${problems.map((p) => `- ${p}`).join("\n")}` : "";
    const { data, usage } = await deps.ask(base + retry, lessonSchema, { model: store.cfg().models.text, label: `writing a lesson from ${entry.episode}` });
    run?.addCost(usage.usd, usage.ms, "lesson", usage.provider);
    out = data;
    problems = checkLesson(data, lessons.length);
    if (!problems.length) break;
  }
  if (!out || problems.length) throw new Error(`the lesson for ${entry.episode} still breaks the rules: ${problems.join("; ")}`);

  const today = store.today();
  const lesson = out.lesson.trim();
  const index = out.action === "refine" && out.refines !== null ? out.refines - 1 : -1;
  const old = lessons[index];
  store.lessons.set(old ? lessons.map((l, i) => (i === index ? { ...l, lesson, from: `${l.from}, ${entry.episode}`, date: today } : l)) : [...lessons, { lesson, from: entry.episode, date: today, why: out.why }]);
  run?.note(`lesson: ${entry.episode} flopped (${v.multiple}×): ${old ? `lesson ${index + 1} sharpened` : "new lesson"}`);
  run?.save();
  return [
    `Day-${v.day} results: ${entry.episode} flopped`,
    `${v.multiple}× your normal views. ${old ? `I sharpened lesson ${index + 1}` : "New lesson"} for the next scripts:`,
    `"${lesson}"`,
    `Why: ${out.why}`,
  ].join("\n");
}
