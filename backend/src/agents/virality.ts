// S41.7 (E41, issue #94): the virality score. Pacing and the hook's timing are measured from the voice timing; the
// other four parts and 1–3 fixes come from one cheap AI call. Saved as run.virality. Guidance only: the cover step
// runs it and a failure is a note, never a failed video.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Timing } from "../../video/src/types.ts";
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { viralityAiSchema } from "../lib/schemas.ts";
import { shown } from "../lib/scriptCheck.ts";
import { settingsOf } from "../lib/settings.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { measuredFixes, mergeFixes, paceOf, totalOf, type Virality } from "../lib/virality.ts";

export interface ViralityDeps {
  store: Pick<Store, "cfg">;
  ask: typeof ask;
  videoDir: string;
}

/** Scores the episode's script and saves run.virality. Null (with a note) when there is no voice timing yet. */
export async function scoreVirality(state: Run, deps: ViralityDeps = { store: defaultStore, ask, videoDir: "" }): Promise<Virality | null> {
  const id = state.episode;
  if (typeof id !== "string") return null;
  const timingFile = join(deps.videoDir, "src", "timing", `${id}.json`);
  if (!existsSync(timingFile)) {
    state.note("virality: no voice timing yet; not scored");
    return null;
  }
  const timing = JSON.parse(readFileSync(timingFile, "utf8")) as Timing;
  const pace = paceOf(timing);
  const script = state.script as { title: string; lines: string[] }; // the cover step checked it before this runs
  const cfg = deps.store.cfg();
  const text = prompt("virality", {
    language: settingsOf(state, cfg).language,
    niche: cfg.niche,
    audience: cfg.audience,
    title: script.title,
    lines: script.lines.map((l, i) => `${i + 1}: ${shown(l)}`).join("\n"),
  });
  const { data, usage } = await deps.ask(text, viralityAiSchema, { model: cfg.models.text, label: "scoring virality" });
  state.addCost(usage.usd, usage.ms, "cover", usage);
  const v: Virality = {
    total: 0,
    hook: data.hook,
    pacing: pace.score,
    clarity: data.clarity,
    emotion: data.emotion,
    shareability: data.shareability,
    fixes: mergeFixes(measuredFixes(pace), data.fixes),
    pace: { changes: pace.changes, inBand: pace.inBand, deadAir: pace.deadAir, longestHold: pace.longestHold, hookOnTime: pace.hookOnTime },
    at: new Date().toISOString(),
  };
  v.total = totalOf(v);
  state.virality = v;
  state.note(`virality: ${v.total}/100 (hook ${v.hook}, pacing ${v.pacing}, clarity ${v.clarity}, emotion ${v.emotion}, shareability ${v.shareability})`);
  return v;
}
