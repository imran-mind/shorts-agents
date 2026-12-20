// Script agent: writes today's script from the topic and a proven hook, checked in code.
import { hookForScript } from "./hooks.ts";
import { gadgetOf, gadgetRules, speakUnits } from "../lib/gadget.ts";
import { snapshotOf, templateRules } from "../lib/templates.ts";
import { SIMILAR_AT, similarityNote, similarityTo } from "../lib/safety.ts";
import { pastVideos } from "./safety.ts";
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { scriptSchema, savedTopicSchema, type HookBank, type Lessons, type ScriptOutput } from "../lib/schemas.ts";
import { checkScript, totalWords } from "../lib/scriptCheck.ts";
import { voiceOf } from "../lib/overrides.ts";
import { voiceArgs } from "../lib/video.ts";
import { pinSettings, settingsOf } from "../lib/settings.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";

export const FALLBACK_HOOK = { hook: "Almost every developer gets [this] wrong. Do you?", type: "Question" };

/** A hook picked at random from the 5 with the highest multiple; the fallback if the bank is empty. */
export function pickHook(bank: HookBank, random: () => number = Math.random): { hook: string; type: string } {
  const top = bank.toSorted((a, b) => (b.multiple ?? 0) - (a.multiple ?? 0)).slice(0, 5);
  const chosen = top[Math.floor(random() * top.length)];
  return chosen ? { hook: chosen.hook, type: chosen.type } : FALLBACK_HOOK;
}

const lessonLines = (lessons: Lessons) =>
  lessons.length ? lessons.map((l) => `- ${l.lesson}`).join("\n") : "(none yet)";

/** The retry note: what failed, and the script that failed, so the next try fixes it. */
export const retryNote = (failures: string[], previous: ScriptOutput) =>
  [
    "Your previous script broke these rules. Fix every one and keep what was good:",
    ...failures.map((f) => `- ${f}`),
    "",
    "Previous script:",
    ...previous.lines.map((l, i) => `${i}: ${l}`),
  ].join("\n");

export interface ScriptDeps {
  /** E28: allRuns/runState (when given) compare the draft with the creator's recent videos. */
  store: Pick<Store, "cfg" | "hookBank" | "lessons"> & Partial<Pick<Store, "allRuns" | "runState">>;
  ask: typeof ask;
  random?: () => number;
  /** Where the voice keys are read (default: process.env). */
  env?: Record<string, string | undefined>;
}

export async function run(state: Run, deps: ScriptDeps = { store: defaultStore, ask }): Promise<void> {
  const { store } = deps;
  const cfg = store.cfg();
  const parsed = savedTopicSchema.safeParse(state.topic);
  if (!parsed.success) throw new Error("No topic in this run yet: run `step strategy` first");
  const topic = parsed.data;

  // S41.7: the hook the hooks step scored for this video; else a pick from the bank.
  const hook = hookForScript(state) ?? pickHook(store.hookBank.get(), deps.random);
  // Today's language and length are pinned on the run, so fact check, video and edits use the same ones.
  // S43.5: the script is sized for the voice that will speak it (no --engine = the free Kokoro voice).
  const kokoro = !voiceArgs("e00", voiceOf(cfg.video, state), deps.env ?? process.env, cfg.language).args.includes("--engine");
  const settings = pinSettings(state, cfg, kokoro);
  const { shape } = settingsOf(state, cfg);
  const vars = {
    language: settings.language,
    target_seconds: settings.targetSeconds,
    topic: topic.topic,
    angle: topic.angle,
    twist: topic.twist,
    // Runs from before S3.7 have no takeaway: the twist, stated plainly, is the closest thing.
    takeaway: topic.takeaway ?? topic.twist,
    hook: hook.hook,
    hook_type: hook.type,
    min_lines: shape.minLines,
    max_lines: shape.maxLines,
    twist_line: shape.twistLine,
    min_words: shape.minWords,
    max_words: shape.maxWords,
    lessons: lessonLines(store.lessons.get()),
    // E23: the video's template (its snapshot); a video from before E23 has none.
    // E38: a gadget showcase is held to the specs the creator reviewed (lib/gadget.ts).
    template_rules: [templateRules(snapshotOf(state)), gadgetRules(gadgetOf(state), settings.language)].filter(Boolean).join("\n\n"),
    // E28: the creator's own angle (Create → Your angle), the heart of the script when given.
    creator_angle: typeof state.angle === "string" && state.angle.trim() ? state.angle.trim() : "(none given: use the strategy's angle)",
  };
  // E28: the creator's recent videos, so a draft that copies one is rewritten once.
  const past = store.allRuns && store.runState ? pastVideos(store.allRuns().map((id) => store.runState!(id)), state.date) : [];
  let similarRetried = false;
  const limits = shape;

  let retry = "";
  let failures: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { data, usage } = await deps.ask(prompt("script", { ...vars, retry }), scriptSchema, {
      model: cfg.models.text,
      label: retry ? "rewriting the script to fit the rules" : "writing the script",
    });
    state.addCost(usage.usd, usage.ms, "script", usage);
    const script = { ...data, slug: data.slug.trim(), title: data.title.trim(), lines: data.lines.map((l) => l.trim()) };
    failures = checkScript(script, limits);
    const similar = similarityTo({ title: script.title, lines: script.lines }, past);
    if (failures.length === 0 && similar.score >= SIMILAR_AT && !similarRetried) {
      similarRetried = true;
      attempt--; // a rewrite for originality doesn't use up a rules retry
      state.note(`script: too similar to "${similar.closest?.title}" (${similar.score}/100): writing it fresh`);
      retry = similarityNote(similar);
      continue;
    }
    if (failures.length === 0) {
      // E38: in a showcase, units after a number are written so the voice reads them right (captions keep the unit).
      if (gadgetOf(state)) script.lines = script.lines.map((l) => speakUnits(l, settings.language));
      state.script = { ...script, hook: hook.hook, hookType: hook.type, words: totalWords(script.lines) };
      state.note(`script: "${script.title}", ${script.lines.length} lines, ${totalWords(script.lines)} words (hook: ${hook.type})`);
      return;
    }
    state.note(`script: try ${attempt} broke ${failures.length} rules: ${failures.join("; ")}`);
    retry = retryNote(failures, script);
  }
  throw new Error(`The script still breaks the rules after a retry: ${failures.join("; ")}`);
}
