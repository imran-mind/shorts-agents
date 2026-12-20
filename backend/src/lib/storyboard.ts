// Storyboard (E43): ask() writes one shared visual world and an image prompt per scene for the fact-checked lines;
// checked in code, then each prompt gets the world and the look's suffix.
import type { ask } from "./llm.ts";
import { prompt } from "./prompts.ts";
import { MOODS, storyboardSchema, type Storyboard } from "./scenes.ts";
import type { Config, CostWho } from "./schemas.ts";
import { shown } from "./scriptCheck.ts";
import { MAX_IMAGES, VISUAL_STYLE_PROMPTS, type VisualStyle } from "./looks.ts";

/** The script lines each image covers: one per line, or neighbours shared evenly when there are more than `max` lines. */
export function imageSpans(lineCount: number, max = MAX_IMAGES): { from: number; to: number }[] {
  const n = Math.min(lineCount, max);
  return Array.from({ length: n }, (_, i) => ({ from: Math.floor((i * lineCount) / n), to: Math.floor(((i + 1) * lineCount) / n) - 1 }));
}

/** Things an image model would draw as garbled writing. */
const WRITING = /\b(text|captions?|subtitles?|letters?|lettering|typography|logos?|watermarks?|speech bubbles?|handwriting|written|signs? (?:saying|reading)|labell?ed)\b/i;

/** What's wrong with one image prompt (or the shared world); null when it's fine. */
export function promptProblem(p: string): string | null {
  if (!p.trim()) return "is empty";
  const word = WRITING.exec(p)?.[0];
  if (word) return `mentions "${word}": describe only things to see, never writing (not even "no ${word}")`;
  if (/["“”«»]/.test(p)) return "has quotation marks: an image can't show words";
  if (/\d/.test(p)) return "has digits: describe the idea without numbers";
  if (/[\u0900-\u097F]/.test(p)) return "isn't in English";
  return null;
}

/** Boilerplate a model copies from the look or adds by habit: "8k", "9:16", "no text", "no watermark". */
const BOILERPLATE = /\b(?:ultra[- ]detailed|(?:4|8|16)k(?: (?:resolution|render|quality))?|9:16(?: (?:vertical|portrait))?(?: (?:composition|format|aspect ratio|frame))?|(?:no|without)(?: any)? (?:text|writing|words|letters|numbers|digits|logos?|watermarks?|signs)(?:(?:,? (?:or|and|no)|,) (?:text|writing|words|letters|numbers|digits|logos?|watermarks?|signs))*)\b/gi;

/** The prompt without that boilerplate: the look is added in code, so copies of it are dropped, not sent back for a rewrite. */
export const tidyPrompt = (p: string) =>
  p.replace(BOILERPLATE, "").replace(/\(\s*\)/g, "").replace(/\s+/g, " ").replace(/(?:\s*,)+(?=\s*[,.;]|\s*$)/g, "").replace(/\s+([,.;])/g, "$1").replace(/([.;,])(?:\s*[.;,])+/g, "$1").replace(/^[\s,.;]+/, "").trim();

/** The board in scene order, without boilerplate or scenes the script doesn't have (a model sometimes adds a 13th). */
export function tidyBoard(b: Storyboard, count: number): Storyboard {
  const scenes = Array.from({ length: count }, (_, i) => b.scenes.find((s) => s.scene === i + 1)).filter((s) => s !== undefined);
  return { ...b, visualAnchor: tidyPrompt(b.visualAnchor), scenes: scenes.map((s) => ({ ...s, imagePrompt: tidyPrompt(s.imagePrompt) })) };
}

export function checkStoryboard(b: Storyboard, count: number): string[] {
  const failures: string[] = [];
  if (b.scenes.length !== count) failures.push(`${b.scenes.length} scenes; there must be exactly ${count}`);
  const world = promptProblem(b.visualAnchor);
  if (world) failures.push(`visualAnchor ${world}`);
  const seen = new Map<string, number>();
  b.scenes.forEach((s, i) => {
    const problem = promptProblem(s.imagePrompt);
    if (problem) failures.push(`scene ${i + 1}: the image prompt ${problem}`);
    const key = s.imagePrompt.toLowerCase().replace(/\W+/g, " ").trim();
    const first = seen.get(key);
    if (first !== undefined) failures.push(`scene ${i + 1} repeats scene ${first + 1}: every scene needs its own picture`);
    else seen.set(key, i);
  });
  return failures;
}

/** What the image model gets: the scene, the shared world, the look. */
export const fullPrompt = (imagePrompt: string, anchor: string, style: VisualStyle) =>
  `${imagePrompt.trim().replace(/[.\s]+$/, "")}. Consistent world: ${anchor.trim().replace(/[.\s]+$/, "")}. ${VISUAL_STYLE_PROMPTS[style]}`;

export interface StoryboardDeps {
  cfg: () => Config;
  ask: typeof ask;
  onCost: (usd: number, ms: number, who?: CostWho) => void;
}

const TRIES = 3;

export async function writeStoryboard(input: { title: string; lines: string[]; topic?: string; twist?: string; style: VisualStyle }, deps: StoryboardDeps): Promise<Storyboard> {
  const spans = imageSpans(input.lines.length);
  const vars = {
    title: input.title,
    topic: input.topic ?? input.title,
    twist: input.twist ?? "(see the script)",
    look: tidyPrompt(VISUAL_STYLE_PROMPTS[input.style]),
    count: spans.length,
    moods: MOODS.join(", "),
    scenes: spans.map((s, i) => `${i + 1}: ${input.lines.slice(s.from, s.to + 1).map(shown).join(" ")}`).join("\n"),
  };
  let retry = "";
  let failures: string[] = [];
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    const { data: raw, usage } = await deps.ask(prompt("storyboard", { ...vars, retry }), storyboardSchema, {
      model: deps.cfg().models.text,
      label: retry ? "fixing the storyboard" : "drawing up the storyboard",
    });
    deps.onCost(usage.usd, usage.ms, usage);
    const data = tidyBoard(raw, spans.length);
    failures = checkStoryboard(data, spans.length);
    if (!failures.length) return data;
    retry = ["Your previous storyboard broke these rules. Fix every one:", ...failures.map((f) => `- ${f}`), "", "Previous storyboard:", JSON.stringify(data)].join("\n");
  }
  throw new Error(`The storyboard still breaks the rules after ${TRIES} tries: ${failures.join("; ")}`);
}
