// Runs the local Remotion CLI (no shell, works on Windows and macOS) and shared helpers for the scripts.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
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
