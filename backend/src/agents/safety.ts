// E28 (issue #26): the Monetization Safety step, after the fact check. Compares the script with the creator's recent
// videos (in code), classifies it for sensitive advice, distressing content and clickbait (one cheap AI call),
// records what AI the video uses and whether YouTube's altered/synthetic disclosure applies, and saves the verdict
// with its reasons and fixes (run.safety). Guidance only: it never blocks the video.
import type { z } from "zod";
import { hasClone } from "../lib/clonescripts.ts";
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { classificationSchema, scriptSchema, type Config, type RunData } from "../lib/schemas.ts";
import { shown } from "../lib/scriptCheck.ts";
import { disclosureFor, safetyOf, similarityTo, type AiUse, type PastVideo } from "../lib/safety.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { earlyKey, startEarly, takeEarly } from "../lib/early.ts";

/** The creator's other videos that have a script, oldest first. */
export function pastVideos(runs: readonly RunData[], except: string): PastVideo[] {
  return runs
    .filter((r) => r.date !== except)
    .flatMap((r) => {
      const s = scriptSchema.safeParse(r.script);
      if (!s.success) return [];
      const extra = r.script as { hookType?: string };
      const video = r.video as { music?: string | null; style?: string } | undefined;
      return [{ runId: r.date, title: s.data.title, lines: s.data.lines, hookType: extra.hookType, music: video?.music ?? null, style: typeof r.style === "string" ? r.style : undefined }];
    })
    .sort((a, b) => a.runId.localeCompare(b.runId, "en", { numeric: true }));
}

/** What AI a video made with these settings uses. */
export function aiUseOf(cfg: Pick<Config, "video">): AiUse {
  const v = cfg.video;
  const cloned = (v.engine === "fish" && hasClone(v.clones.fish)) || (v.engine === "sarvam" && hasClone(v.clones.sarvam) && (v.sarvamVoice === "clone" || v.sarvamHinglishVoice === "clone"));
  return { voice: cloned ? "cloned" : "synthetic", voiceEngine: v.engine, visuals: "animated", music: "library", script: "ai-assisted" };
}

export interface SafetyDeps {
  store: Pick<Store, "cfg" | "allRuns" | "runState">;
  ask: typeof ask;
}

/** The classification prompt for a script (the early call and the step must ask exactly the same). */
const classifyPrompt = (title: string, lines: readonly string[]) => prompt("safety", { title, script: lines.map((l, i) => `${i}: ${shown(l)}`).join("\n") });

/**
 * S41.2: starts the classification call now, beside the fact check (both only read the script). The step uses it
 * when the fact check left the words as they were; a rewritten script is classified again. Since S41.3 the safety
 * step itself runs beside the fact check (lib/nodes.ts), so the pipeline no longer starts this; a caller running
 * steps one by one still can.
 */
export function startEarlySafety(state: Run, deps: SafetyDeps = { store: defaultStore, ask }): void {
  const parsed = scriptSchema.safeParse(state.script);
  if (!parsed.success) return;
  const text = classifyPrompt(parsed.data.title, parsed.data.lines);
  const model = deps.store.cfg().models.text;
  startEarly(state.date, "safety check", "safety", earlyKey({ text, model }), async (addCost) => {
    const { data, usage } = await deps.ask(text, classificationSchema, { model, label: "checking monetization safety (beside the fact check)" });
    addCost(usage.usd, usage.ms, usage);
    return data;
  });
}

export async function run(state: Run, deps: SafetyDeps = { store: defaultStore, ask }): Promise<void> {
  const cfg = deps.store.cfg();
  const parsed = scriptSchema.safeParse(state.script);
  if (!parsed.success) throw new Error("No script in this run yet: run `step script` first");
  const script = parsed.data;
  const past = pastVideos(deps.store.allRuns().map((id) => deps.store.runState(id)), state.date);
  const similarity = similarityTo({ title: script.title, lines: script.lines, hookType: (state.script as { hookType?: string }).hookType }, past);

  const text = classifyPrompt(script.title, script.lines);
  const early = await takeEarly<z.infer<typeof classificationSchema>>(state, "safety check", earlyKey({ text, model: cfg.models.text }), "safety");
  let classification = early;
  if (!classification) {
    const { data, usage } = await deps.ask(text, classificationSchema, { model: cfg.models.text, label: "checking monetization safety" });
    state.addCost(usage.usd, usage.ms, "safety", usage);
    classification = data;
  }

  const ai = aiUseOf(cfg);
  const disclosure = disclosureFor(ai);
  const review = state.review as { status?: string; editedPct?: number } | undefined;
  const { verdict, factors } = safetyOf({
    similarity,
    angle: typeof state.angle === "string" && state.angle.trim().length > 0,
    reviewed: review?.status === "approved",
    editedPct: review?.editedPct ?? 0,
    classification,
    disclosure,
    aiPersona: true, // every narration today is an AI voice (a cloned one too); the Recording Studio (#16) changes this
  });
  state.safety = { verdict, factors, similarity, classification, ai, disclosure, at: new Date().toISOString() };
  const label = verdict === "safe" ? "Safe" : verdict === "review" ? "Review" : "High risk";
  state.note(`safety: ${label} (similarity ${similarity.score}/100${classification.sensitive !== "none" ? `, ${classification.sensitive} topic` : ""}; disclosure ${disclosure.required ? "on" : "off"})`);
}
