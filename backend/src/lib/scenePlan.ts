// Scene planner: ask() picks a scene + props + cue word per script line; checked in code, one retry.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ask } from "./llm.ts";
import { prompt } from "./prompts.ts";
import { ICONS, MOODS, SCENE_NAMES, scenePlanSchema, type ScenePlan } from "./scenes.ts";
import { shown, spoken } from "./scriptCheck.ts";
import type { Config, CostWho } from "./schemas.ts";
import type { Language } from "./settings.ts";
import type { Timing } from "../../video/src/types.ts";

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Whether the cue word is one of the line's words (spoken or shown side). */
export function cueInLine(cueWord: string, line: string): boolean {
  const target = norm(cueWord);
  if (!target) return false;
  const words = [...spoken(line).split(/\s+/), ...shown(line).split(/\s+/)].map(norm);
  return words.some((w) => w === target || (target.length >= 3 && w.includes(target)));
}

/** Every hard rule the plan breaks, as sentences the planner can act on; empty when it passes. */
export function checkPlan(plan: ScenePlan, lines: string[]): string[] {
  const failures: string[] = [];
  const byLine = new Map<number, number>();
  for (const s of plan.scenes) byLine.set(s.line, (byLine.get(s.line) ?? 0) + 1);
  lines.forEach((_, i) => {
    const n = byLine.get(i) ?? 0;
    if (n === 0) failures.push(`line ${i} has no scene`);
    if (n > 1) failures.push(`line ${i} has ${n} scenes; exactly one per line`);
  });
  for (const s of plan.scenes) {
    const line = lines[s.line];
    if (line === undefined) failures.push(`scene for line ${s.line}, but the script has lines 0 to ${lines.length - 1}`);
    else if (!cueInLine(s.cueWord, line)) failures.push(`line ${s.line}: cue word "${s.cueWord}" is not a word in that line`);
    if (s.scene === "CodeBlock" && s.props.highlight >= s.props.code.length)
      failures.push(`line ${s.line}: CodeBlock highlight ${s.props.highlight} but only ${s.props.code.length} code lines`);
  }
  const last = plan.scenes.find((s) => s.line === lines.length - 1);
  // New plans end on Takeaway (S3.7); LoopEnd stays valid so older episodes can still be edited.
  // E38: a gadget showcase ends on its spec grid.
  if (last && last.scene !== "Takeaway" && last.scene !== "LoopEnd" && last.scene !== "SpecGrid")
    failures.push(`the last line (${lines.length - 1}) must use Takeaway, not ${last.scene}`);
  return failures;
}

/** The plan in line order (the model may list scenes out of order). */
export const ordered = (plan: ScenePlan): ScenePlan => ({ ...plan, scenes: plan.scenes.toSorted((a, b) => a.line - b.line) });

export interface PlanInput {
  title: string;
  lines: string[];
  topic?: string;
  twist?: string;
  /** The run's language, for the on-screen text. */
  language?: Language;
}

export interface PlanDeps {
  cfg: () => Config;
  ask: typeof ask;
  videoDir: string;
  /** Called with each Claude call's cost, so the caller can log it. */
  onCost: (usd: number, ms: number, who?: CostWho) => void;
}

export async function planScenes(input: PlanInput, deps: PlanDeps): Promise<ScenePlan> {
  const guide = readFileSync(join(deps.videoDir, "PRODUCTION-GUIDE.md"), "utf8");
  const vars = {
    ...(input.language ? { language: input.language } : {}),
    guide,
    title: input.title,
    topic: input.topic ?? input.title,
    twist: input.twist ?? "(see the script)",
    script: input.lines.map((l, i) => `${i}: ${shown(l)}`).join("\n"),
    last_line: input.lines.length - 1,
    scenes: SCENE_NAMES.join(", "),
    icons: ICONS.join(", "),
    moods: MOODS.join(", "),
  };
  let retry = "";
  let failures: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { data, usage } = await deps.ask(prompt("scenes", { ...vars, retry }), scenePlanSchema, { model: deps.cfg().models.text, label: retry ? "re-planning the scenes" : "planning the scenes" });
    deps.onCost(usage.usd, usage.ms, usage);
    failures = checkPlan(data, input.lines);
    if (failures.length === 0) return ordered(data);
    retry = ["Your previous plan broke these rules. Fix every one:", ...failures.map((f) => `- ${f}`)].join("\n");
  }
  throw new Error(`The scene plan still breaks the rules after a retry: ${failures.join("; ")}`);
}

// ---------- S41.4: the plan fitted to the voice's timing ----------

/** The least time a scene's visual should be on screen after its cue, in seconds. */
export const MIN_SHOW = 0.8;

/**
 * S41.4: the plan is written from the words only (beside the voice, S41.2), so once the voice is timed each scene's
 * cue is checked against it: a cue the timing can't find (it would fall back to the line start), or one so late in
 * its line that its visual would flash for less than MIN_SHOW, moves to the line's first word. Words, scenes and
 * props never change; only cue words move. Returns the fitted plan and what moved.
 */
export function fitPlan(plan: ScenePlan, timing: Timing): { plan: ScenePlan; moved: { line: number; from: string; to: string }[] } {
  const moved: { line: number; from: string; to: string }[] = [];
  const scenes = plan.scenes.map((s) => {
    const span = timing.lines[s.line];
    const words = timing.words.filter((w) => w.line === s.line);
    const first = words.find((w) => (w.shown || w.text).trim());
    if (!span || !first) return s;
    const target = norm(s.cueWord);
    const hit =
      words.find((w) => norm(w.text) === target || norm(w.shown) === target) ??
      words.find((w) => target.length >= 3 && (norm(w.shown).includes(target) || norm(w.text).startsWith(target)));
    const tooLate = hit ? span.e - hit.start < MIN_SHOW && span.e - first.start >= MIN_SHOW : false;
    if (hit && !tooLate) return s;
    const to = (first.shown || first.text).replace(/[^\p{L}\p{N}'-]+/gu, "") || first.text;
    if (norm(to) === target) return s;
    moved.push({ line: s.line, from: s.cueWord, to });
    return { ...s, cueWord: to };
  });
  return { plan: { ...plan, scenes }, moved };
}
