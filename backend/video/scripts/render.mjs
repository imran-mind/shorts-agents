// Final render: node scripts/render.mjs <eNN>  →  out/<eNN>-<slug>.mp4 (H.264). Retries once on a temp-folder error.
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { concurrency, episode, remotion, retryOnTempError, source, VIDEO } from "./remotion.mjs";

const id = process.argv[2];
try {
  const { script, frames } = episode(id);
  const out = join(VIDEO, "out", `${id}-${script.slug}.mp4`);
  mkdirSync(join(VIDEO, "out"), { recursive: true });
  const started = Date.now();
  // E41 S41.2: the warm bundle and every core; same codec, size, fps and quality as before.
  const from = await source();
  await retryOnTempError(() => remotion(["render", ...from, id, out, "--codec=h264", `--concurrency=${concurrency()}`, "--log=error"]));
  const seconds = (Date.now() - started) / 1000;
  console.log(JSON.stringify({ out, frames, mb: +(statSync(out).size / 1e6).toFixed(1), renderSeconds: Math.round(seconds) }));
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
