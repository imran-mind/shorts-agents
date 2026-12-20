// Runs the local Remotion CLI (no shell, works on Windows and macOS) and shared helpers for the scripts.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const VIDEO = join(dirname(fileURLToPath(import.meta.url)), "..");
const CLI = join(VIDEO, "node_modules", "@remotion", "cli", "remotion-cli.js");

// Keep in step with src/layout.ts.
export const FPS = 30;
export const TAIL_SECONDS = 0.25;

/** Runs `remotion <args>`; resolves with its output, rejects with the last lines on failure. */
export function remotion(args, { quiet = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd: VIDEO });
    let out = "";
    const collect = (chunk) => {
      out += chunk;
      if (!quiet) process.stderr.write(chunk);
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve(out) : reject(Object.assign(new Error(`remotion ${args[0]} failed (exit ${code}):\n${out.trim().split("\n").slice(-12).join("\n")}`), { output: out })),
    );
  });
}

/** The episode's script (src/scripts/<id>.json, one file per episode) and its timing; throws a clear error when missing. */
export function episode(id) {
  if (!/^e\d{2,}$/.test(id ?? "")) throw new Error(`Usage: node scripts/<script>.mjs <eNN>  (got "${id ?? ""}")`);
  let script;
  try {
    script = JSON.parse(readFileSync(join(VIDEO, "src", "scripts", `${id}.json`), "utf8"));
  } catch {
    throw new Error(`${id} has no script: src/scripts/${id}.json is missing`);
  }
  let timing;
  try {
    timing = JSON.parse(readFileSync(join(VIDEO, "src", "timing", `${id}.json`), "utf8"));
  } catch {
    throw new Error(`No timing for ${id}: run the voice first (tts/voice.py ${id})`);
  }
  return { script, timing, frames: Math.round((timing.duration + TAIL_SECONDS) * FPS) };
}

/** Errors from a busy or vanished temp folder (Windows antivirus, cleanup races): worth one retry. */
export const isTempError = (e) => /EBUSY|EPERM|ENOTEMPTY|ENOENT[^\n]*(te?mp|remotion)/i.test(String(e?.output ?? e?.message ?? e));

/** Runs fn, and once more if it failed on a temp-folder error. */
export async function retryOnTempError(fn, log = console.error) {
  try {
    return await fn();
  } catch (e) {
    if (!isTempError(e)) throw e;
    log("Temp-folder error; retrying once.");
    return fn();
  }
}

// ---------- S41.2: a warm bundle and all CPUs ----------

/** Where the warm bundles live (git-ignored); the newest few are kept. */
export const BUNDLES = join(VIDEO, ".bundle");
const KEEP_BUNDLES = 3;

/**
 * Frames rendered at once: RENDER_CONCURRENCY (a number, or a percentage such as "75%"), else every CPU.
 * Remotion's own default is half the CPUs; all of them renders about 20% faster on the 4-vCPU server.
 */
export function concurrencyOf(env = process.env, cpus = availableParallelism()) {
  const raw = String(env.RENDER_CONCURRENCY ?? "").trim();
  const pct = /^(\d{1,3})%$/.exec(raw);
  const n = pct ? Math.round((cpus * Number(pct[1])) / 100) : Number(raw) || cpus;
  return Math.max(1, Math.min(cpus, Math.floor(n)));
}

/** Every file under a folder (relative path → stat), skipping dot folders. */
function walk(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full, base, out);
    else if (e.isFile()) out.push(full);
  }
  return out;
}

/**
 * What the bundle is made from: the engine's code and the episodes' data in src/ (by content), the public assets
 * (by size and time: voices and music are large) and the backend files the engine imports (src/lib). Any change
 * there gives a new key, so a bundle is never stale.
 */
export function bundleKey(video = VIDEO) {
  const h = createHash("sha256");
  for (const f of ["package.json", "remotion.config.ts", "tsconfig.json"].map((n) => join(video, n)).filter(existsSync)) h.update(f).update(readFileSync(f));
  for (const f of walk(join(video, "src")).sort()) h.update(f).update(readFileSync(f));
  for (const f of [...walk(join(video, "public")), ...walk(join(video, "..", "src", "lib"))].sort()) {
    const st = statSync(f);
    h.update(`${f}:${st.size}:${st.mtimeMs}`);
  }
  return h.digest("hex").slice(0, 20);
}

/**
 * The episode project bundled once and reused by the contact sheet, the render and the cover (S41.2): a bundle with
 * the same key is used as is, else `remotion bundle` makes one. Returns its folder, or null when bundling failed
 * (the caller then renders from the entry point as before, so a video never fails for this).
 */
export async function warmBundle({ log = console.error } = {}) {
  try {
    const key = bundleKey();
    const dir = join(BUNDLES, key);
    if (existsSync(join(dir, "index.html"))) return dir;
    const tmp = join(BUNDLES, `${key}.tmp-${process.pid}`);
    rmSync(tmp, { recursive: true, force: true });
    await remotion(["bundle", "--out-dir", tmp, "--log=error"], { quiet: true });
    try {
      renameSync(tmp, dir);
    } catch {
      rmSync(tmp, { recursive: true, force: true }); // another job made the same bundle first
    }
    prune(key);
    return existsSync(join(dir, "index.html")) ? dir : null;
  } catch (e) {
    log(`Bundle not reused (${String(e?.message ?? e).split("\n")[0]}); rendering from the entry point.`);
    return null;
  }
}

/** Removes all but the newest bundles. */
function prune(keep) {
  const dirs = readdirSync(BUNDLES, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.includes(".tmp-"))
    .map((e) => ({ name: e.name, t: statSync(join(BUNDLES, e.name)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  for (const d of dirs.slice(KEEP_BUNDLES)) if (d.name !== keep) rmSync(join(BUNDLES, d.name), { recursive: true, force: true });
}

/** The serve URL for a `render`/`still` (the warm bundle) as leading arguments, or none for the entry point. */
export async function source() {
  const dir = await warmBundle();
  return dir ? [dir] : [];
}

// ---------- S41.5: chunked render ----------

/**
 * Parts a chunked render makes: RENDER_CHUNKS (a number; 1 or unset = one render as before). Never more parts than
 * one per 2 seconds of video, so short videos stay one render.
 */
export function chunksOf(env = process.env, frames = 0, fps = FPS) {
  const n = Math.floor(Number(String(env.RENDER_CHUNKS ?? "").trim()) || 1);
  return Math.max(1, Math.min(n, 8, Math.floor(frames / (2 * fps)) || 1));
}

/** `n` contiguous frame ranges [first, last] covering 0…frames-1, as even as possible. */
export function chunkRanges(frames, n) {
  const parts = Math.max(1, Math.min(n, frames));
  const out = [];
  for (let i = 0; i < parts; i++) {
    const a = Math.floor((i * frames) / parts);
    const b = Math.floor(((i + 1) * frames) / parts) - 1;
    out.push([a, b]);
  }
  return out;
}

/**
 * S41.5: renders a composition in `n` frame ranges at once (video only, each H.264 part starts on its own keyframe),
 * the whole soundtrack once (AAC in .m4a, so the sound never has a seam), then joins the parts and the sound without
 * re-encoding (Remotion's ffmpeg: concat demuxer, `-c copy`). Same codec, size and frame rate as one render.
 */
export async function renderChunked({ from = [], id, out, frames, n, concurrency, tmpDir }) {
  const { mkdirSync, rmSync, writeFileSync } = await import("node:fs");
  const dir = tmpDir ?? join(VIDEO, "out", `.chunks-${id}-${process.pid}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  try {
    const ranges = chunkRanges(frames, n);
    const per = Math.max(1, Math.round(concurrency / ranges.length));
    const parts = ranges.map((_, i) => join(dir, `part-${String(i).padStart(2, "0")}.mp4`));
    const sound = join(dir, "sound.m4a"); // m4a, not raw .aac: keeps the AAC start padding, so the sound stays in sync
    await Promise.all([
      ...ranges.map(([a, b], i) =>
        retryOnTempError(() => remotion(["render", ...from, id, parts[i], "--codec=h264", "--muted", `--frames=${a}-${b}`, `--concurrency=${per}`, "--log=error"], { quiet: true })),
      ),
      retryOnTempError(() => remotion(["render", ...from, id, sound, "--codec=aac", "--enforce-audio-track", "--concurrency=1", "--log=error"], { quiet: true })),
    ]);
    const list = join(dir, "parts.txt");
    writeFileSync(list, parts.map((p) => `file '${p.replaceAll("'", "'\\''")}'`).join("\n") + "\n");
    await remotion(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", list, "-i", sound,
      "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-movflags", "+faststart", "-shortest", out], { quiet: true });
    return { parts: ranges.length, concurrencyPerPart: per };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
