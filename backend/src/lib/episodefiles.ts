// Each episode's files in the shared video project (E17). Its script is src/scripts/<id>.json (one file per episode,
// was one scripts.json for everyone), so a video edit or frame check can be given its own episode's files and denied
// every other user's: jobTools() builds the Claude Code rules that do it.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readJSON, writeJSON } from "./store.ts";

import type { CaptionStyleId, EditStyleId } from "./editing.ts";
import type { LayoutId } from "./layouts.ts";

/**
 * One episode's script file. `layout` (E22): none = reel, as every video before layouts. `editing` / `captions` (E31):
 * the editing and caption style; none = classic, as every video before the editing engine.
 */
export type ScriptEntry = {
  slug: string;
  title: string;
  lines: string[];
  style: string;
  music: string | null;
  layout?: LayoutId;
  editing?: EditStyleId;
  captions?: CaptionStyleId;
};

const EPISODE = /^e\d{2,}$/;
const scriptsDir = (videoDir: string) => join(videoDir, "src", "scripts");
export function scriptPath(videoDir: string, id: string): string {
  if (!EPISODE.test(id)) throw new Error(`"${id}" isn't an episode id`);
  return join(scriptsDir(videoDir), `${id}.json`);
}

/** Once: the old shared src/scripts.json becomes one file per episode (a file already there wins), then it is removed. */
export function splitScripts(videoDir: string): number {
  const old = join(videoDir, "src", "scripts.json");
  if (!existsSync(old)) return 0;
  const all = JSON.parse(readFileSync(old, "utf8") || "{}") as Record<string, ScriptEntry>;
  if (!Object.keys(all).length) return 0; // already split (the server keeps an emptied file it can't delete)
  mkdirSync(scriptsDir(videoDir), { recursive: true });
  let n = 0;
  for (const [id, entry] of Object.entries(all)) {
    if (!EPISODE.test(id) || existsSync(scriptPath(videoDir, id))) continue;
    writeJSON(scriptPath(videoDir, id), entry);
    n++;
  }
  try {
    rmSync(old);
  } catch {
    writeFileSync(old, "{}\n"); // a file mounted into a container can't be removed: empty it instead
  }
  return n;
}

export function readScript(videoDir: string, id: string): ScriptEntry | null {
  splitScripts(videoDir);
  return readJSON(scriptPath(videoDir, id), null) as ScriptEntry | null;
}

export function writeScript(videoDir: string, id: string, entry: ScriptEntry): void {
  splitScripts(videoDir);
  mkdirSync(scriptsDir(videoDir), { recursive: true });
  writeJSON(scriptPath(videoDir, id), entry);
}

/** Every episode id with a file anywhere in the video project (scripts, plans, timing, voices, renders, sheets). */
export function episodeIdsIn(videoDir: string): string[] {
  splitScripts(videoDir);
  const ids = new Set<string>();
  for (const dir of [["src", "scripts"], ["src", "plans"], ["src", "timing"], ["public", "voice"], ["out"], ["out", "review"]]) {
    const d = join(videoDir, ...dir);
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d)) {
      const m = /^(e\d{2,})(?=[.-])/.exec(f);
      if (m) ids.add(m[1]!);
    }
  }
  return [...ids].sort();
}

/**
 * The Claude Code rules for a video edit or frame check of one episode. Reads stay inside the video project (anything
 * outside, like backend/.env or data/, isn't allowed), every other episode's files are denied, and edits are allowed
 * only on this episode's plan (and script, for an edit). The shared scene library (and the type check its edits need)
 * only for the owner, whose project it is. work() runs without acceptEdits, so nothing else can be written.
 */
export function jobTools(videoDir: string, id: string, opts: { scriptEdits: boolean; sceneEdits: boolean }): { allowed: string[]; denied: string[] } {
  if (!EPISODE.test(id)) throw new Error(`"${id}" isn't an episode id`);
  const allowed = ["Read(./src/**)", `Read(./out/review/${id}.jpg)`, "Glob", "Grep", `Edit(./src/plans/${id}.json)`];
  if (opts.scriptEdits) allowed.push(`Edit(./src/scripts/${id}.json)`);
  if (opts.sceneEdits) allowed.push("Edit(./src/scenes/**)", "Bash(npx tsc:*)");
  const denied = episodeIdsIn(videoDir)
    .filter((x) => x !== id)
    .flatMap((x) => [`Read(./**/${x}.*)`, `Read(./**/${x}-*)`]);
  return { allowed, denied };
}

/** Whether this job may edit the shared scene library: the owner's (SHORTS_OWNER from users.envFor; no login: the owner). */
export const sceneEditsAllowed = (env: NodeJS.ProcessEnv) => env.SHORTS_OWNER !== "0";
