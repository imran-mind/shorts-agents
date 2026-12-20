// Video agent: episode ID → src/scripts/<id>.json → voice (Google or Kokoro) + timing → scene plan → music → contact sheet.
// It never changes the script's words.
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import type { Timing } from "../../video/src/types.ts";
import { join, resolve } from "node:path";
import { ask } from "../lib/llm.ts";
import { pickTrack, tracksFor } from "../lib/music.ts";
import { moodOf, snapshotOf } from "../lib/templates.ts";
import { planScenes } from "../lib/scenePlan.ts";
import { scriptSchema, savedTopicSchema } from "../lib/schemas.ts";
import { readJSON, ROOT, store as defaultStore, writeJSON, type Run, type Store } from "../lib/store.ts";
import { sectionVisible } from "../lib/features.ts";
import { runEditing, runLayout, settingsOf } from "../lib/settings.ts";
import { venvPython, voiceArgs } from "../lib/video.ts";
import { voiceOf } from "../lib/overrides.ts";
import { featuredProblem, gadgetOf, showcasePlan, type RunGadget } from "../lib/gadget.ts";
import type { ScenePlan } from "../lib/scenes.ts";
import { episodeIdsIn, readScript, writeScript, type ScriptEntry } from "../lib/episodefiles.ts";
import { createHash } from "node:crypto";
import { stable } from "../lib/checkpoint.ts";
import { trackEvent } from "../lib/events.ts";
import { timed } from "../lib/timings.ts";

/** E33 (issue #45): what the voice and the scene plan were made from, so a retry reuses them when nothing changed. */
export interface VideoParts {
  voice?: { key: string; duration: number; words: number; fallbackLines: number[] };
  plan?: { key: string };
}
const partKey = (v: unknown) => createHash("sha256").update(stable(v)).digest("hex").slice(0, 32);

/** The saved part when its key still matches and its files exist; else null (made again). */
export function reusable<T extends { key: string }>(saved: T | undefined, key: string, files: readonly string[]): T | null {
  return saved && saved.key === key && files.every((f) => existsSync(f)) ? saved : null;
}

export type ScriptsFile = Record<string, ScriptEntry>;

/** The next unused episode ID after every ID seen anywhere: e01, e02, … (never reused). */
export function nextEpisodeId(used: Iterable<string>): string {
  let max = 0;
  for (const id of used) {
    const m = /^e(\d+)$/.exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `e${String(max + 1).padStart(2, "0")}`;
}

/** The last JSON object a command printed (our scripts end with a one-line summary). */
export function lastJson<T>(output: string): T {
  const line = output.trim().split(/\r?\n/).reverse().find((l) => l.trim().startsWith("{"));
  if (!line) throw new Error(`Expected a JSON summary, got:\n${output.trim().split("\n").slice(-8).join("\n")}`);
  return JSON.parse(line) as T;
}

/** Runs a command without a shell; resolves with stdout, rejects with the last lines of output. */
export function exec(cmd: string, args: string[], cwd: string, timeoutMs = 10 * 60_000): Promise<string> {
  return new Promise((done, fail) => {
    const child = spawn(cmd, args, { cwd, timeout: timeoutMs, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    let out = "";
    let err = "";
    child.stdout.on("data", (c) => (out += c));
    child.stderr.on("data", (c) => (err += c));
    child.on("error", fail);
    child.on("close", (code) => {
      if (code === 0) return done(out);
      const tail = (err || out).trim().split(/\r?\n/).filter((l) => !/warn/i.test(l)).slice(-10).join("\n");
      fail(new Error(`${[cmd, ...args].join(" ")} failed (exit ${code}):\n${tail}`));
    });
  });
}

/** E32: a Recording Studio run's voice file and word timing (from the transcribe step), or null for a generated voice. */
export function recordedVoice(state: Run, dataDir: string): { voice: string; timing: Timing } | null {
  if (!state.recording) return null;
  const t = state.transcript as { voice?: string; timing?: Timing } | undefined;
  if (!t?.voice || !t.timing?.lines?.length) throw new Error("This recording isn't transcribed yet: run `step transcribe` first");
  const voice = join(dataDir, t.voice);
  if (!existsSync(voice)) throw new Error("The recording's voice file is missing: run `step transcribe` again");
  return { voice, timing: t.timing };
}

export interface VideoDeps {
  store: Pick<Store, "cfg" | "posted" | "allRuns" | "runState" | "dataDir">;
  ask: typeof ask;
  exec: typeof exec;
  /** The video project folder (default: config video.project from the repo root). */
  videoDir?: string;
  /** Where GOOGLE_TTS_API_KEY is read (default: process.env). */
  env?: Record<string, string | undefined>;
}

export async function run(state: Run, deps: VideoDeps = { store: defaultStore, ask, exec }): Promise<void> {
  const { store } = deps;
  const cfg = store.cfg();
  const videoDir = deps.videoDir ?? resolve(ROOT, cfg.video.project);
  const parsed = scriptSchema.safeParse(state.script);
  if (!parsed.success) throw new Error("No script in this run yet: run `step script` and `step factcheck` first");
  const script = parsed.data;
  const fc = state.factcheck as { pass?: boolean } | undefined;
  if (!fc?.pass) throw new Error("The script hasn't passed the fact check: run `step factcheck` first");
  const style = typeof state.style === "string" ? state.style : (cfg.styles[0]?.name ?? "box-world");
  const topic = savedTopicSchema.safeParse(state.topic);
  // E22: the layout chosen for this video (or the user's default), pinned so edits and re-renders keep it.
  const layout = runLayout(state, cfg);
  state.layout = layout;
  // E31: the editing style (pacing, punch-ins, captions), pinned the same way; classic when the flag is off.
  const editing = runEditing(state, cfg, sectionVisible("editingStyle"));
  state.editing = editing;

  // 1. Episode ID: keep this run's ID on a re-run; otherwise the next one never used anywhere.
  const others = store.allRuns().filter((id) => id !== state.date);
  const used = [
    ...episodeIdsIn(videoDir),
    ...store.posted.get().map((p) => p.episode),
    ...others.map((id) => store.runState(id).episode).filter((e): e is string => typeof e === "string"),
  ];
  const id = typeof state.episode === "string" ? state.episode : nextEpisodeId(used);
  state.episode = id;

  // 2. The script, words exactly as fact-checked.
  writeScript(videoDir, id, { slug: script.slug, title: script.title, lines: [...script.lines], style, music: readScript(videoDir, id)?.music ?? null, layout, editing: editing.editing, ...(editing.captions ? { captions: editing.captions } : {}) });
  state.save();

  // 3 + 4. E41 S41.2: the voice and the scene plan side by side: the plan is made from the words only, not the timing.
  const { language } = settingsOf(state, cfg);
  const parts: VideoParts = { ...((state.videoParts as VideoParts | undefined) ?? {}) };
  const keep = (k: "voice" | "plan", v: VideoParts["voice"] | VideoParts["plan"]) => {
    (parts as Record<string, unknown>)[k] = v;
    state.videoParts = { ...((state.videoParts as VideoParts | undefined) ?? {}), [k]: v };
    state.save();
  };

  // 3. Voice + word timing: E32, a recording's own voice and the transcript's timing; else a generated voice.
  const makeVoice = async (): Promise<{ duration: number; words: number; fallbackLines: number[] }> => {
    const recorded = recordedVoice(state, store.dataDir);
    if (recorded) {
      mkdirSync(join(videoDir, "public", "voice"), { recursive: true });
      copyFileSync(recorded.voice, join(videoDir, "public", "voice", `${id}.wav`));
      writeJSON(join(videoDir, "src", "timing", `${id}.json`), recorded.timing);
      const v = { duration: recorded.timing.duration, words: recorded.timing.words.length, fallbackLines: [] };
      state.note(`video: ${id} your recorded voice, ${v.duration.toFixed(1)} s, ${v.words} words`);
      return v;
    }
    const python = venvPython(videoDir);
    if (!existsSync(python))
      throw new Error(`Kokoro's Python venv is missing (${python}). Create it with the commands under "Video engine" in CLAUDE.md`);
    const say = voiceArgs(id, voiceOf(cfg.video, state), deps.env ?? process.env, language); // E37: the run's own voice model
    if (say.note) state.note(`video: ${say.note}`);
    if (say.clone) state.voiceClone = say.clone; // issue #87: which cloned voice spoke this video (its language; fallback = the other one)
    // E33: a retry with the same words and voice settings reuses the voice it already made (no new cost, same audio).
    const key = partKey({ lines: script.lines, args: say.args });
    const saved = reusable(parts.voice, key, [join(videoDir, "public", "voice", `${id}.wav`), join(videoDir, "src", "timing", `${id}.json`)]);
    let v: { duration: number; words: number; fallbackLines: number[] };
    if (saved) {
      v = { duration: saved.duration, words: saved.words, fallbackLines: saved.fallbackLines };
      state.note(`video: reused the voice from the last attempt (${v.duration.toFixed(1)} s)`);
      trackEvent("NodeReused", { runId: state.date, node: "video.voice" });
    } else {
      v = lastJson<{ duration: number; words: number; fallbackLines: number[] }>(await timed(state, "video.voice", () => deps.exec(python, say.args, videoDir)));
      keep("voice", { key, ...v });
    }
    state.note(
      `video: ${id} voice ${v.duration.toFixed(1)} s, ${v.words} words` + (v.fallbackLines.length ? ` (estimated timing on lines ${v.fallbackLines.join(", ")})` : ""),
    );
    return v;
  };

  // 4. Scene plan.
  const planInput = { title: script.title, lines: script.lines, topic: topic.success ? topic.data.topic : undefined, twist: topic.success ? topic.data.twist : undefined, language };
  const planFile = join(videoDir, "src", "plans", `${id}.json`);
  const makePlan = async (): Promise<ScenePlan> => {
    // E33: a retry reuses the scene plan made from the same words and layout.
    const planKey = partKey({ ...planInput, layout });
    const oldPlan = reusable(parts.plan, planKey, [planFile]) ? (readJSON(planFile) as ScenePlan | null) : null;
    if (oldPlan?.scenes?.length) {
      state.note(`video: reused the scene plan from the last attempt (${oldPlan.scenes.length} scenes)`);
      trackEvent("NodeReused", { runId: state.date, node: "video.plan" });
      return oldPlan;
    }
    // E38 (issue #89): a 3D Gadget Showcase is planned in code (2.5D product shots with spec call-outs, no AI call).
    const gadget = gadgetOf(state);
    const made = gadget
      ? showcaseFor(state, gadget, script.lines, id, videoDir, store.dataDir)
      : await timed(state, "video.plan", () => planScenes(planInput, { cfg: store.cfg, ask: deps.ask, videoDir, onCost: (usd, ms, who) => state.addCost(usd, ms, "video", who) }));
    writeJSON(planFile, made);
    keep("plan", { key: planKey });
    return made;
  };

  // Both finish before the step goes on or fails, so a failed one never leaves the other writing in the background.
  const [voiceDone, planDone] = await Promise.allSettled([makeVoice(), makePlan()]);
  if (voiceDone.status === "rejected") throw voiceDone.reason;
  if (planDone.status === "rejected") throw planDone.reason;
  const voice = voiceDone.value;
  const plan = planDone.value;

  // 5. Music: a track for the mood, not one of the last 3 used.
  const recent = others.map((r) => (store.runState(r).video as { music?: string | null } | undefined)?.music).filter((m): m is string => !!m);
  // E23: the template's music mood, else the plan's; a template mood with no tracks falls back to the plan's.
  const want = moodOf(snapshotOf(state));
  const mood = want && tracksFor(videoDir, want).length ? want : plan.mood;
  const music = pickTrack(tracksFor(videoDir, mood), recent);
  const current = readScript(videoDir, id);
  if (!current) throw new Error(`${id}'s script file vanished from src/scripts`);
  writeScript(videoDir, id, { ...current, music });
  if (current.lines.join("\n") !== script.lines.join("\n")) throw new Error(`src/scripts/${id}.json no longer matches the fact-checked script`);

  // 6. Contact sheet.
  const sheet = lastJson<{ sheet: string; seconds: number }>(await timed(state, "video.sheet", () => deps.exec(process.execPath, ["scripts/sheet.mjs", id], videoDir)));

  state.video = {
    episode: id,
    slug: script.slug,
    style,
    layout,
    mood,
    music,
    duration: voice.duration,
    scenes: plan.scenes.map((s) => s.scene),
    sheet: sheet.sheet,
  };
  const types = new Set(plan.scenes.map((s) => s.scene)).size;
  state.note(
    `video: ${id} ${layout === "reel" ? "" : `${layout} `}planned (${plan.scenes.length} scenes, ${types} types, mood ${mood}, ` +
      `${music ? `music ${music}` : `no music: add tracks to video/public/music/${mood}/`}), contact sheet ${sheet.sheet}`,
  );
}

/**
 * E38: the showcase's scene plan: the creator's product images copied where the video engine reads them
 * (video/public/gadget/<episode>-<n>.<ext>), then `showcasePlan` (lib/gadget.ts). Records the 3D visuals line
 * (the 2.5D tier costs nothing) and the Template3DRendered event. Never planned from unreviewed specs.
 */
export function showcaseFor(state: Run, g: RunGadget, lines: readonly string[], id: string, videoDir: string, dataDir: string): ScenePlan {
  const t0 = Date.now();
  if (g.review?.status !== "approved" || featuredProblem(g.featured)) throw new Error("The specs aren't reviewed yet: approve them in the spec review first");
  const images: string[] = [];
  for (const [n, file] of (g.images ?? []).entries()) {
    const from = join(dataDir, "gadget", file);
    if (!existsSync(from)) continue;
    const rel = `gadget/${id}-${n + 1}.${file.split(".").pop()}`;
    mkdirSync(join(videoDir, "public", "gadget"), { recursive: true });
    copyFileSync(from, join(videoDir, "public", rel));
    images.push(rel);
  }
  const plan = showcasePlan({ lines, featured: g.featured!, product: g.product || g.name, kind: g.kind ?? "other", images, seed: `${state.date}:${id}` });
  const missing = plan.callouts.length < g.featured!.length;
  state.callouts = plan.callouts;
  state.visuals3d = { tier: "2.5d", images: images.length, fallbackUsed: false };
  state.addCost(0, Date.now() - t0, "3d-visuals");
  trackEvent("Template3DRendered", { runId: state.date, tier: "2.5d", durationMs: Date.now() - t0, costUsd: 0, fallbackUsed: false, images: images.length });
  state.note(`video: 2.5D showcase, ${plan.callouts.length} spec call-outs${missing ? " (a spec no line named got none)" : ""}, ${images.length ? `${images.length} of your images` : "a drawn product (no image uploaded)"}`);
  const { callouts: _, ...scenes } = plan;
  return scenes;
}
