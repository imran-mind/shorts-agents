// Frame check: work() reviews the contact sheet and fixes the plan (or a scene); code re-validates every fix,
// reverts a broken one, re-renders the sheet, then renders the final MP4.
import { timed } from "../lib/timings.ts";
import { blobFromEnv } from "../lib/blob.ts";
import { userIdOf } from "../lib/db.ts";
import { startEarlyUpload } from "../lib/videofiles.ts";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { needKey, work } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { checkPlan } from "../lib/scenePlan.ts";
import { checkFacelessPlan, imageViews, readFacelessPlan } from "../lib/faceless.ts";
import { facelessPlanSchema, scenePlanSchema, type FacelessPlan } from "../lib/scenes.ts";
import { scriptSchema } from "../lib/schemas.ts";
import { languageRule, settingsOf } from "../lib/settings.ts";
import { ROOT, store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { exec, lastJson } from "./video.ts";
import { jobTools, readScript, sceneEditsAllowed, scriptPath } from "../lib/episodefiles.ts";

/** The frame check's tools (E17): this episode's plan, the scene library only for the owner, others' files denied. */
export function framecheckTools(videoDir: string, id: string, env: NodeJS.ProcessEnv): { allowedTools: string[]; disallowedTools: string[] } {
  const t = jobTools(videoDir, id, { scriptEdits: false, sceneEdits: sceneEditsAllowed(env) });
  return { allowedTools: t.allowed, disallowedTools: t.denied };
}

export type Verdict = { kind: "clean" } | { kind: "fixed"; what: string } | { kind: "unclear"; text: string };

/** The verdict on the answer's last CLEAN / FIXED: line. */
export function parseVerdict(text: string): Verdict {
  const lines = text.trim().split(/\r?\n/).map((l) => l.trim().replace(/^[`*]+|[`*]+$/g, ""));
  for (const line of lines.toReversed()) {
    if (/^CLEAN\.?$/i.test(line)) return { kind: "clean" };
    const m = /^FIXED:\s*(.+)$/i.exec(line);
    if (m?.[1]) return { kind: "fixed", what: m[1] };
  }
  return { kind: "unclear", text: text.trim().slice(-200) };
}

/** Copies of the files a fix may touch, to restore if it breaks something. */
export function snapshot(files: string[]): Map<string, string> {
  return new Map(files.filter((f) => existsSync(f)).map((f) => [f, readFileSync(f, "utf8")]));
}

export function restore(snap: Map<string, string>): void {
  for (const [file, text] of snap) writeFileSync(file, text);
}

export const changedFiles = (snap: Map<string, string>) =>
  [...snap].filter(([file, text]) => !existsSync(file) || readFileSync(file, "utf8") !== text).map(([file]) => file);

/** What's wrong with the episode after a fix (empty when it's fine). Never parses free text. */
export function validateEpisode(videoDir: string, id: string, lines: string[]): string[] {
  const problems: string[] = [];
  if ((readScript(videoDir, id)?.lines ?? []).join("\n") !== lines.join("\n")) problems.push("the script's words changed");
  try {
    const raw = JSON.parse(readFileSync(join(videoDir, "src", "plans", `${id}.json`), "utf8")) as unknown;
    if (raw && typeof raw === "object" && "template" in raw) {
      const story = facelessPlanSchema.safeParse(raw); // E43
      return story.success ? [...problems, ...checkFacelessPlan(story.data, id, lines.length, videoDir)] : [...problems, `the plan is no longer valid: ${story.error.issues[0]?.message ?? ""}`];
    }
    const plan = scenePlanSchema.safeParse(raw);
    if (!plan.success) problems.push(`the plan no longer matches the scene schemas: ${plan.error.issues[0]?.message ?? ""}`);
    else problems.push(...checkPlan(plan.data, lines));
  } catch (e) {
    problems.push(`the plan isn't valid JSON (${e instanceof Error ? e.message : e})`);
  }
  return problems;
}

/** What a story's pictures were drawn from. */
const words = (p: FacelessPlan) => JSON.stringify([p.visualStyle, p.visualAnchor, p.scenes.map((s) => s.prompt)]);

export interface FramecheckDeps {
  store: Pick<Store, "cfg">;
  work: typeof work;
  exec: typeof exec;
  videoDir?: string;
  /** The keys this job runs with (default process.env). */
  env?: NodeJS.ProcessEnv;
}

export async function run(state: Run, deps: FramecheckDeps = { store: defaultStore, work, exec }): Promise<void> {
  const cfg = deps.store.cfg();
  const videoDir = deps.videoDir ?? resolve(ROOT, cfg.video.project);
  const id = state.episode;
  if (typeof id !== "string") throw new Error("No episode in this run yet: run `step video` first");
  // E16: the frame check is a Claude agent; a user on OpenAI without a Claude key gets the video unchecked.
  if (needKey(deps.env ?? process.env, "claude")) {
    state.note("framecheck: skipped: the frame check needs a Claude API key (Set up)");
    return;
  }
  const lines = scriptSchema.parse(state.script).lines;
  readScript(videoDir, id); // the old shared scripts.json becomes one file per episode first
  const planFile = join(videoDir, "src", "plans", `${id}.json`);
  const scenesDir = join(videoDir, "src", "scenes");
  const sceneFiles = readdirSync(scenesDir).filter((f) => f.endsWith(".tsx")).map((f) => join(scenesDir, f));
  const sheetFile = join(videoDir, "out", "review", `${id}.jpg`);
  const story = readFacelessPlan(videoDir, id); // E43: pictures instead of scenes
  const rounds: { round: number; verdict: string; reverted?: string }[] = [];

  if (!existsSync(sheetFile)) await timed("sheet", () => deps.exec(process.execPath, ["scripts/sheet.mjs", id], videoDir));

  for (let round = 1; round <= cfg.video.maxFixRounds; round++) {
    const snap = snapshot([planFile, scriptPath(videoDir, id), ...sceneFiles]);
    const { text, usage } = await deps.work(
      prompt(story ? "framecheck-faceless" : "framecheck", {
        episode: id,
        round,
        max_rounds: cfg.video.maxFixRounds,
        sheet: relative(videoDir, sheetFile).replaceAll("\\", "/"),
        plan: relative(videoDir, planFile).replaceAll("\\", "/"),
        language_rule: languageRule(settingsOf(state, cfg).language),
      }),
      { cwd: videoDir, ...framecheckTools(videoDir, id, deps.env ?? process.env), model: cfg.models.text, label: `checking ${id}'s frames (round ${round})` },
    );
    state.addCost(usage.usd, usage.ms, "framecheck", usage);
    const verdict = parseVerdict(text);
    const label = verdict.kind === "clean" ? "CLEAN" : verdict.kind === "fixed" ? `FIXED: ${verdict.what}` : `no verdict (${verdict.text})`;
    const changed = changedFiles(snap);

    // Check the fix in code; revert it if it broke the plan, the words or the build.
    let problems = changed.length ? validateEpisode(videoDir, id, lines) : [];
    const now = story && changed.length && !problems.length ? readFacelessPlan(videoDir, id) : null;
    if (story && now === null && changed.length && !problems.length) problems = ["the plan isn't an AI faceless story any more"];
    if (story && now && words(now) !== words(story)) problems = ["the prompts changed, but pictures aren't drawn again here"];
    if (!problems.length && changed.some((f) => f.endsWith(".tsx"))) {
      try {
        await timed("typecheck", () => deps.exec(process.execPath, [join(videoDir, "node_modules", "typescript", "bin", "tsc"), "--noEmit"], videoDir));
      } catch (e) {
        problems = [`the scene code no longer type-checks (${e instanceof Error ? e.message.split("\n").slice(1, 3).join(" ") : e})`];
      }
    }
    if (problems.length) {
      restore(snap);
      rounds.push({ round, verdict: label, reverted: problems.join("; ") });
      state.note(`framecheck: round ${round} ${label} — reverted: ${problems.join("; ")}`);
    } else {
      rounds.push({ round, verdict: label });
      state.note(`framecheck: round ${round} ${label}${changed.length ? ` (${changed.length} file(s) changed)` : ""}`);
    }
    state.framecheck = { rounds };
    state.save();

    if (changed.length && !problems.length) await timed("sheet", () => deps.exec(process.execPath, ["scripts/sheet.mjs", id], videoDir));
    if (verdict.kind !== "fixed" || problems.length) break;
  }

  const final = story && readFacelessPlan(videoDir, id);
  if (final) state.video = { ...(state.video as object), images: imageViews(final, videoDir) };

  // Final render.
  const render = lastJson<{ out: string; mb: number; renderSeconds: number }>(await timed("render", () => deps.exec(process.execPath, ["scripts/render.mjs", id], videoDir)));
  state.render = { mp4: render.out, mb: render.mb, sheet: sheetFile };
  state.note(`framecheck: rendered ${render.out} (${render.mb} MB in ${render.renderSeconds} s)`);
  // S41.6: the MP4 starts uploading now, while the cover is made; approval takes it if it's still this file and version.
  const version = ((state.approval as { version?: number } | undefined)?.version ?? 0) + 1;
  startEarlyUpload(state, render.out, { blob: blobFromEnv(process.env), userId: userIdOf(process.env), version });
}
