// Cover image: node scripts/cover.mjs <eNN> <line>  →  out/<eNN>-cover.jpg, the frame in the middle of that line.
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { episode, FPS, remotion, retryOnTempError, source, VIDEO } from "./remotion.mjs";

/** The frame in the middle of a line, inside the video. */
export function coverFrame(timing, line, frames) {
  const span = timing.lines[line];
  if (!span) throw new Error(`Line ${line} doesn't exist (the script has lines 0 to ${timing.lines.length - 1})`);
  return Math.min(frames - 1, Math.max(0, Math.round(((span.s + span.e) / 2) * FPS)));
}

if (import.meta.url === `file:///${process.argv[1]?.replaceAll("\\", "/").replace(/^\//, "")}`) {
  const [id, lineArg] = process.argv.slice(2);
  try {
    const { timing, frames } = episode(id);
    const frame = coverFrame(timing, Number(lineArg ?? 0), frames);
    const out = join(VIDEO, "out", `${id}-cover.jpg`);
    mkdirSync(join(VIDEO, "out"), { recursive: true });
    const from = await source(); // S41.2: the render's warm bundle
    await retryOnTempError(() => remotion(["still", ...from, id, out, `--frame=${frame}`, "--image-format=jpeg", "--jpeg-quality=92", "--log=error"]));
    console.log(JSON.stringify({ cover: out, frame, kb: Math.round(statSync(out).size / 1000) }));
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  }
}
