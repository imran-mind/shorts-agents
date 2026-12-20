// Runs the local Remotion CLI (no shell, works on Windows and macOS) and shared helpers for the scripts.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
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

// ---------- E41 S41.2: a warm bundle and every CPU core ----------

const BUNDLES = join(VIDEO, "out", "bundles");

/** Every file the bundle is made from (src/, public/, the config and package files) with its size and time. */
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile()) {
      const st = statSync(p);
      out.push(`${p.slice(VIDEO.length)}:${st.size}:${Math.round(st.mtimeMs)}`);
    }
  }
  return out;
}

/** The bundle's key: changes whenever a scene, script, plan, timing, voice, track or the config changes. */
export function bundleKey() {
  const files = [...walk(join(VIDEO, "src")), ...walk(join(VIDEO, "public")), ...["remotion.config.ts", "package.json", "package-lock.json"].flatMap((f) => walk1(f))];
  return createHash("sha256").update(files.sort().join("\n")).digest("hex").slice(0, 16);
}
function walk1(name) {
  const p = join(VIDEO, name);
  if (!existsSync(p)) return [];
  const st = statSync(p);
  return [`/${name}:${st.size}:${Math.round(st.mtimeMs)}`];
}

/**
 * The project bundled once (out/bundles/<key>) and reused by the sheet, the render and the cover still until a file
 * changes: before, every `remotion still/render` bundled the whole project again. Older bundles are removed.
 * Returns the bundle folder (Remotion takes a folder with index.html as its serve URL), or null to bundle as before.
 */
export async function warmBundle(log = console.error) {
  if (process.env.REMOTION_WARM_BUNDLE === "0") return null;
  try {
    const key = bundleKey();
    const dir = join(BUNDLES, key);
    if (existsSync(join(dir, "index.html"))) return dir;
    mkdirSync(BUNDLES, { recursive: true });
    const tmp = join(BUNDLES, `${key}.tmp-${process.pid}`);
    rmSync(tmp, { recursive: true, force: true });
    await remotion(["bundle", "--out-dir", tmp, "--log=error"], { quiet: true });
    try {
      renameSync(tmp, dir);
    } catch {
      rmSync(tmp, { recursive: true, force: true }); // another job made the same bundle first
    }
    for (const old of readdirSync(BUNDLES)) if (old !== key && !old.includes(".tmp-")) rmSync(join(BUNDLES, old), { recursive: true, force: true });
    return existsSync(join(dir, "index.html")) ? dir : null;
  } catch (e) {
    log(`Warm bundle not made (${String(e?.message ?? e).split("\n")[0]}); bundling as before.`);
    return null;
  }
}

/** Render threads: REMOTION_CONCURRENCY (a number or "50%"), else every core. */
export function concurrency(env = process.env) {
  const v = env.REMOTION_CONCURRENCY?.trim();
  if (v && /^\d+%?$/.test(v)) return v;
  return String(Math.max(1, availableParallelism()));
}

/** The serve URL argument(s) for render/still: [bundle] when warm, else [] (the config's entry point). */
export async function source() {
  const dir = await warmBundle();
  return dir ? [dir] : [];
}
