// Contact sheet: node scripts/sheet.mjs <eNN> [n=36]  →  out/review/<eNN>.jpg
// Renders the <eNN>-sheet composition: the episode frozen at n evenly spaced frames, tiled (src/Sheet.tsx).
// (Remotion's bundled ffmpeg has no select/tile filters, so the tiling happens in Remotion itself.)
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { episode, remotion, retryOnTempError, source, VIDEO } from "./remotion.mjs";

const [id, nArg] = process.argv.slice(2);
try {
  episode(id); // clear errors for a missing script or timing
  const n = Math.max(4, Number(nArg ?? 36) || 36);
  const review = join(VIDEO, "out", "review");
  mkdirSync(review, { recursive: true });
  const sheet = join(review, `${id}.jpg`);
  const started = Date.now();
  const from = await source(); // S41.2: the warm bundle the render reuses
  await retryOnTempError(() =>
    remotion(["still", ...from, `${id}-sheet`, sheet, `--props=${JSON.stringify({ n })}`, "--image-format=jpeg", "--jpeg-quality=85", "--log=error"]),
  );
  console.log(JSON.stringify({ sheet, tiles: n, seconds: Math.round((Date.now() - started) / 1000) }));
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
