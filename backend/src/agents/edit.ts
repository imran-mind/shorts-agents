// Edit loop: apply the owner's typed request with work(), check it in code, redo what it affects,
// re-render the sheet, MP4 and cover. Returns the one-line "what changed" for the next approval message.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { ask, work } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { checkPlan, planScenes } from "../lib/scenePlan.ts";
import { imageViews, readFacelessPlan, redraw } from "../lib/faceless.ts";
import type { generateImages } from "../lib/images.ts";
import { scenePlanSchema } from "../lib/scenes.ts";
import { VISUAL_STYLE_IDS } from "../lib/looks.ts";
import { scriptSchema, savedTopicSchema } from "../lib/schemas.ts";
import { checkScript, totalWords } from "../lib/scriptCheck.ts";
import { ROOT, store as defaultStore, writeJSON, type Run, type Store } from "../lib/store.ts";
import { languageRule, settingsOf } from "../lib/settings.ts";
import { venvPython, voiceArgs } from "../lib/video.ts";
import { voiceOf } from "../lib/overrides.ts";
import * as factcheck from "./factcheck.ts";
import { changedFiles, restore, snapshot, validateEpisode } from "./framecheck.ts";
import { exec, lastJson } from "./video.ts";
import { jobTools, readScript, sceneEditsAllowed, scriptPath, writeScript } from "../lib/episodefiles.ts";

/** An edit's tools (E17): this episode's plan and script, the scene library only for the owner; others' files denied. */
function toolsFor(videoDir: string, id: string, env: NodeJS.ProcessEnv): { allowedTools: string[]; disallowedTools: string[] } {
  const t = jobTools(videoDir, id, { scriptEdits: true, sceneEdits: sceneEditsAllowed(env) });
  return { allowedTools: t.allowed, disallowedTools: t.denied };
}

/** The CHANGED: line of the answer, or the answer's last line. */
export function parseChanged(text: string): string {
  const lines = text.trim().split(/\r?\n/).map((l) => l.trim().replace(/^[`*]+|[`*]+$/g, "")).filter(Boolean);
  for (const l of lines.toReversed()) {
    const m = /^CHANGED:\s*(.+)$/i.exec(l);
    if (m?.[1]) return m[1];
  }
  return lines.at(-1)?.slice(0, 200) ?? "updated the video";
}

export interface EditDeps {
  store: Pick<Store, "cfg">;
  work: typeof work;
  ask: typeof ask;
  exec: typeof exec;
  /** Re-runs the fact check on the run (default: the factcheck agent). */
  factcheck: (state: Run) => Promise<void>;
  videoDir?: string;
  /** The job's environment (default process.env): SHORTS_OWNER decides whether scene files may change (E17). */
  env?: NodeJS.ProcessEnv;
  /** E43: draws the pictures (default: lib/images.ts). */
  images?: typeof generateImages;
}

export const defaultEditDeps = (): EditDeps => ({ store: defaultStore, work, ask, exec, factcheck: (s) => factcheck.run(s) });

export async function editEpisode(state: Run, request: string, deps: EditDeps = defaultEditDeps()): Promise<string> {
  const cfg = deps.store.cfg();
  const videoDir = deps.videoDir ?? resolve(ROOT, cfg.video.project);
  const id = state.episode;
  if (typeof id !== "string") throw new Error("No episode to edit");
  if (!request.trim()) throw new Error("The edit request is empty");
  const before = scriptSchema.parse(state.script);
  const planFile = join(videoDir, "src", "plans", `${id}.json`);
  readScript(videoDir, id); // the old shared scripts.json becomes one file per episode first
  const scriptsFile = scriptPath(videoDir, id);
  const scenesDir = join(videoDir, "src", "scenes");
  const snap = snapshot([planFile, scriptsFile, ...readdirSync(scenesDir).filter((f) => f.endsWith(".tsx")).map((f) => join(scenesDir, f))]);
  const posix = (p: string) => relative(videoDir, p).replaceAll("\\", "/");
  const { language, shape } = settingsOf(state, cfg);

  const story = readFacelessPlan(videoDir, id); // E43: pictures instead of scenes

  const { text, usage } = await deps.work(
    prompt(story ? "edit-faceless" : "edit", {
      styles: VISUAL_STYLE_IDS.join(", "),
      episode: id,
      request: request.trim(),
      plan: posix(planFile),
      sheet: posix(join(videoDir, "out", "review", `${id}.jpg`)),
      min_words: shape.minWords,
      max_words: shape.maxWords,
      language_rule: languageRule(language),
    }),
    { cwd: videoDir, ...toolsFor(videoDir, id, deps.env ?? process.env), model: cfg.models.video, label: `editing ${id}: ${request.trim().slice(0, 60)}` },
  );
  state.addCost(usage.usd, usage.ms, "edit", usage);
  const what = parseChanged(text);
  const changed = changedFiles(snap);
  if (!changed.length) {
    state.note(`edit: nothing changed for "${request.trim()}" (${what})`);
    throw new Error(`The edit didn't change anything: ${what}`);
  }

  const saved = { script: state.script, factcheck: state.factcheck };
  try {
    const lines = readScript(videoDir, id)?.lines ?? [];
    const wordsChanged = lines.join("\n") !== before.lines.join("\n");

    if (wordsChanged) {
      // New words: script rules, then a new fact check (which may rewrite lines), the voice and the plan.
      const failures = checkScript({ ...before, lines }, shape);
      if (lines.length !== before.lines.length) failures.push(`the script now has ${lines.length} lines instead of ${before.lines.length}`);
      if (failures.length) throw new Error(`the new script breaks the rules: ${failures.join("; ")}`);
      state.script = { ...(state.script as object), lines, words: totalWords(lines) };
      state.save();
      await deps.factcheck(state);
      const checked = scriptSchema.parse(state.script).lines;
      const latest = readScript(videoDir, id);
      if (!latest) throw new Error(`${id}'s script file vanished from src/scripts`);
      writeScript(videoDir, id, { ...latest, lines: checked });
      const say = voiceArgs(id, voiceOf(cfg.video, state), process.env, language); // E37: the run's own voice model
      if (say.note) state.note(`edit: ${say.note}`);
      lastJson(await deps.exec(venvPython(videoDir), say.args, videoDir));
      const plan = story ? null : scenePlanSchema.safeParse(JSON.parse(readFileSync(planFile, "utf8")));
      if (plan && (!plan.success || checkPlan(plan.data, checked).length)) {
        const topic = savedTopicSchema.safeParse(state.topic);
        const fresh = await planScenes(
          { title: before.title, lines: checked, topic: topic.success ? topic.data.topic : undefined, twist: topic.success ? topic.data.twist : undefined, language },
          { cfg: deps.store.cfg, ask: deps.ask, videoDir, onCost: (usd, ms, who) => state.addCost(usd, ms, "edit", who) },
        );
        writeJSON(planFile, fresh);
      }
    } else {
      const problems = validateEpisode(videoDir, id, before.lines);
      if (problems.length) throw new Error(problems.join("; "));
      if (changed.some((f) => f.endsWith(".tsx")))
        await deps.exec(process.execPath, [join(videoDir, "node_modules", "typescript", "bin", "tsc"), "--noEmit"], videoDir);
    }
    if (story) {
      const problems = validateEpisode(videoDir, id, scriptSchema.parse(state.script).lines);
      const after = readFacelessPlan(videoDir, id);
      if (problems.length || !after) throw new Error(problems.join("; ") || "the plan isn't an AI faceless story any more");
      const drawn = await redraw(state, id, story, after, { videoDir, env: deps.env ?? process.env, images: deps.images });
      writeJSON(planFile, drawn);
      state.video = { ...(state.video as object), images: imageViews(drawn, videoDir) };
    }
  } catch (e) {
    restore(snap);
    state.script = saved.script;
    state.factcheck = saved.factcheck;
    state.save();
    state.note(`edit: reverted "${request.trim()}": ${e instanceof Error ? e.message : e}`);
    throw new Error(`The edit couldn't be applied: ${e instanceof Error ? e.message : e}`);
  }

  // S41.7: the virality score was for the old words; an old score would mislead, so the card shows none.
  if (scriptSchema.parse(state.script).lines.join("\n") !== before.lines.join("\n")) state.virality = undefined;

  // Re-render everything the owner will see.
  const sheet = lastJson<{ sheet: string }>(await deps.exec(process.execPath, ["scripts/sheet.mjs", id], videoDir));
  const render = lastJson<{ out: string; mb: number }>(await deps.exec(process.execPath, ["scripts/render.mjs", id], videoDir));
  const meta = state.meta as { coverLine?: number } | undefined;
  const cover = lastJson<{ cover: string; frame: number }>(await deps.exec(process.execPath, ["scripts/cover.mjs", id, String(meta?.coverLine ?? 0)], videoDir));
  state.render = { mp4: render.out, mb: render.mb, sheet: sheet.sheet };
  state.meta = { ...(meta ?? {}), cover: cover.cover, coverFrame: cover.frame };
  state.note(`edit: ${what}`);
  return what;
}
