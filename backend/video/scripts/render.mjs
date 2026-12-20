// Final render: node scripts/render.mjs <eNN>  →  out/<eNN>-<slug>.mp4 (H.264). Retries once on a temp-folder error.
// S41.5: RENDER_CHUNKS=n renders n frame ranges at once and joins them without re-encoding (see renderChunked).
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { chunksOf, concurrencyOf, episode, remotion, renderChunked, retryOnTempError, source, VIDEO } from "./remotion.mjs";

const id = process.argv[2];
try {
  const { script, frames } = episode(id);
  const out = join(VIDEO, "out", `${id}-${script.slug}.mp4`);
  mkdirSync(join(VIDEO, "out"), { recursive: true });
  const started = Date.now();
  // S41.2: the warm bundle (made once per job) and every CPU; same codec, size and frame rate as before.
  const from = await source();
  const concurrency = concurrencyOf();
  // S41.5: RENDER_CHUNKS > 1 renders frame ranges at once and joins them (the owner's choice; off by default).
  const chunks = chunksOf(process.env, frames);
  if (chunks > 1) await renderChunked({ from, id, out, frames, n: chunks, concurrency });
  else await retryOnTempError(() => remotion(["render", ...from, id, out, "--codec=h264", `--concurrency=${concurrency}`, "--log=error"]));
  const seconds = (Date.now() - started) / 1000;
  console.log(JSON.stringify({ out, frames, mb: +(statSync(out).size / 1e6).toFixed(1), renderSeconds: Math.round(seconds), concurrency, chunks, bundled: from.length > 0 }));
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
