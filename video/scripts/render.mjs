// Final render: node scripts/render.mjs <eNN>  →  out/<eNN>-<slug>.mp4 (H.264). Retries once on a temp-folder error.
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { episode, remotion, retryOnTempError, VIDEO } from "./remotion.mjs";

const id = process.argv[2];
try {
  const { script, frames } = episode(id);
  const out = join(VIDEO, "out", `${id}-${script.slug}.mp4`);
  mkdirSync(join(VIDEO, "out"), { recursive: true });
  const started = Date.now();
  await retryOnTempError(() => remotion(["render", id, out, "--codec=h264", "--log=error"]));
  const seconds = (Date.now() - started) / 1000;
  console.log(JSON.stringify({ out, frames, mb: +(statSync(out).size / 1e6).toFixed(1), renderSeconds: Math.round(seconds) }));
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
