// The AI faceless story's camera and cuts (E43). Pure, so the main package's tests can cover it.
import { TAIL_SECONDS, toFrames } from "./layout.ts";
import type { FacelessPlan, Timing } from "./types.ts";

/** Frames a picture takes to fade in over the one before. */
export const FADE_FRAMES = 12;

/** The camera at `p` (0 to 1, already eased) of scene `i`: zoom in, zoom out, pan right, pan left, and again. */
export function camera(i: number, p: number): { scale: number; x: number } {
  switch (i % 4) {
    case 0:
      return { scale: 1 + 0.14 * p, x: 0 };
    case 1:
      return { scale: 1.14 - 0.14 * p, x: 0 };
    case 2:
      return { scale: 1.12, x: -3 + 6 * p };
    default:
      return { scale: 1.12, x: 3 - 6 * p };
  }
}

/** When each picture is on screen, in frames. It stays under the next one until that has faded in, so no cut shows black. */
export function shots(plan: FacelessPlan, timing: Timing): { from: number; to: number }[] {
  const end = toFrames(timing.duration + TAIL_SECONDS);
  const starts = plan.scenes.map((s, i) => (i === 0 ? 0 : toFrames(timing.lines[s.from]?.s ?? 0)));
  return starts.map((from, i) => ({ from, to: Math.max(from + 1, Math.min(end, (starts[i + 1] ?? end) + FADE_FRAMES)) }));
}
