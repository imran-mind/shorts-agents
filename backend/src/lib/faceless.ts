// The AI faceless story's plan (E42): storyboard → pictures → plans/<id>.json, its checks, and redrawing after an edit.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { generateImages, type ImageResult } from "./images.ts";
import { live } from "./live.ts";
import type { FacelessPlan } from "./scenes.ts";
import { facelessPlanSchema } from "./scenes.ts";
import { readJSON, type Run } from "./store.ts";
import { fullPrompt, imageSpans, promptProblem, writeStoryboard, type StoryboardDeps } from "./storyboard.ts";
import { mockImages, type VisualStyle } from "./looks.ts";

type Env = Record<string, string | undefined>;
export interface FacelessDeps {
  videoDir: string;
  env: Env;
  /** Default: lib/images.ts (tests pass a fake). */
  images?: typeof generateImages;
}

const imagesDir = (videoDir: string) => join(videoDir, "public", "images");
const nn = (i: number) => String(i + 1).padStart(2, "0");
export const planPath = (videoDir: string, id: string) => join(videoDir, "src", "plans", `${id}.json`);

/** The saved plan when it is an AI faceless story's, else null (a scene plan, or nothing yet). */
export function readFacelessPlan(videoDir: string, id: string): FacelessPlan | null {
  const r = facelessPlanSchema.safeParse(readJSON(planPath(videoDir, id), null));
  return r.success ? r.data : null;
}

/** Everything wrong with a plan after the frame check or an edit; empty when it can be rendered. */
export function checkFacelessPlan(plan: FacelessPlan, id: string, lineCount: number, videoDir: string): string[] {
  const problems: string[] = [];
  const spans = imageSpans(lineCount);
  if (plan.scenes.length !== spans.length || plan.scenes.some((s, i) => s.from !== spans[i]?.from || s.to !== spans[i]?.to))
    problems.push("the pictures no longer cover the script's lines as planned");
  plan.scenes.forEach((s, i) => {
    if (!basename(s.image).startsWith(`${id}-`) || !existsSync(join(videoDir, "public", s.image))) problems.push(`picture ${i + 1} (${s.image}) isn't one of this episode's files`);
    const p = promptProblem(s.prompt);
    if (p) problems.push(`picture ${i + 1}'s prompt ${p}`);
  });
  const world = promptProblem(plan.visualAnchor);
  if (world) problems.push(`visualAnchor ${world}`);
  return problems;
}

/** "images $0.06", or "images $0.00 (MOCK_IMAGE_GEN)". */
export const imagesCost = (r: Pick<ImageResult, "usd" | "mock">) => `images $${r.usd.toFixed(2)}${r.mock ? " (MOCK_IMAGE_GEN)" : ""}`;

/** Draws pictures and records what they cost, also when the step then fails. */
async function draw(state: Run, jobs: { name: string; prompt: string }[], style: VisualStyle, deps: FacelessDeps): Promise<ImageResult> {
  const t0 = Date.now();
  live(`drawing ${jobs.length} picture${jobs.length === 1 ? "" : "s"}${mockImages(deps.env) ? " (placeholders)" : " at fal.ai"}…`);
  try {
    const r = await (deps.images ?? generateImages)(jobs, { dir: imagesDir(deps.videoDir), style, env: deps.env });
    state.addCost(r.usd, Date.now() - t0, "images");
    return r;
  } catch (e) {
    const usd = (e as { usd?: unknown }).usd;
    if (typeof usd === "number" && usd > 0) state.addCost(usd, Date.now() - t0, "images");
    throw e;
  }
}

/** The storyboard and its pictures. A re-run with the same words and look reuses them instead of paying again. */
export async function buildFaceless(
  state: Run,
  input: { id: string; title: string; lines: string[]; topic?: string; twist?: string; style: VisualStyle },
  deps: FacelessDeps & StoryboardDeps,
): Promise<FacelessPlan> {
  const { id, lines, style } = input;
  const key = createHash("sha256").update(JSON.stringify([lines, style, mockImages(deps.env)])).digest("hex").slice(0, 16);
  const saved = readFacelessPlan(deps.videoDir, id);
  if (saved && (state.images as { key?: string } | undefined)?.key === key && !checkFacelessPlan(saved, id, lines.length, deps.videoDir).length) {
    state.note("video: same words and look, so the pictures are reused");
    return saved;
  }
  const board = await writeStoryboard(input, deps);
  const r = await draw(state, board.scenes.map((s, i) => ({ name: `${id}-${nn(i)}`, prompt: fullPrompt(s.imagePrompt, board.visualAnchor, style) })), style, deps);
  state.images = { key, mock: r.mock, made: r.made, usd: r.usd, reused: r.reused };
  state.note(`video: ${board.scenes.length} pictures (${style}), ${imagesCost(r)}`);
  for (const x of r.reused) state.note(`video: picture ${x.job + 1} reuses a neighbour's: ${x.why}`);
  return {
    template: "ai_faceless_story",
    mood: board.mood,
    visualStyle: style,
    visualAnchor: board.visualAnchor,
    scenes: imageSpans(lines.length).map((s, i) => ({ ...s, prompt: board.scenes[i]!.imagePrompt, image: `images/${r.files[i]}` })),
  };
}

/** After an edit: draws again the pictures whose prompt changed (all of them when the world or look did), under new names. */
export async function redraw(state: Run, id: string, before: FacelessPlan, after: FacelessPlan, deps: FacelessDeps): Promise<FacelessPlan> {
  const all = before.visualStyle !== after.visualStyle || before.visualAnchor !== after.visualAnchor;
  const todo = after.scenes.flatMap((s, i) => (all || s.prompt !== before.scenes[i]?.prompt ? [i] : []));
  if (!todo.length) return after;
  const taken = (name: string) => ["png", "webp", "jpg"].some((x) => existsSync(join(imagesDir(deps.videoDir), `${name}.${x}`)));
  const fresh = (i: number) => {
    let v = 2;
    while (taken(`${id}-${nn(i)}-${v}`)) v++;
    return `${id}-${nn(i)}-${v}`;
  };
  const r = await draw(state, todo.map((i) => ({ name: fresh(i), prompt: fullPrompt(after.scenes[i]!.prompt, after.visualAnchor, after.visualStyle) })), after.visualStyle, deps);
  state.note(`edit: ${todo.length} picture${todo.length === 1 ? "" : "s"} drawn again, ${imagesCost(r)}`);
  const scenes = after.scenes.map((s) => ({ ...s }));
  todo.forEach((i, k) => {
    const failed = r.reused.find((x) => x.job === k);
    if (failed) state.note(`edit: picture ${i + 1} stays as it was: ${failed.why}`);
    else scenes[i]!.image = `images/${r.files[k]}`;
  });
  return { ...after, scenes };
}

/** What the dashboard shows for each picture. */
export const imageViews = (plan: FacelessPlan, videoDir: string) =>
  plan.scenes.map((s) => ({ from: s.from, to: s.to, prompt: s.prompt, file: join(videoDir, "public", s.image) }));
