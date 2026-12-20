// E31 (issue #15): the edit decisions of the pro editing engine, as plain data: where the camera punches in and out
// (pattern interrupts aligned to word starts, never mid-word, in a varied rhythm), the hook's opening punch, and the
// camera's zoom at any time. No React here, so the main package's tests cover it.
import type { EditStyle } from "../../src/lib/editing.ts";
import type { Timing } from "./types.ts";

/** A camera keyframe: from time `t` the zoom moves to `scale`; a `cut` (a scene change) jumps there at once. */
export type Beat = { t: number; scale: number; cut: boolean };

/** The edit decision list of an episode: the camera's keyframes, in time order. JSON, so it can be saved and tested. */
export type EditDecisions = { style: EditStyle["id"]; beats: Beat[] };

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * The camera's beats. Each line starts with a cut back to 100% (the scene change is itself an interrupt). Within a
 * line, a punch-in or a punch-out lands on the first word that starts at least the next gap after the last interrupt:
 * gap = the middle of the style's interrupt range × the next rhythm multiplier, kept between `minGap` and the range's top. No beat in the
 * last 0.6 s of a line, so a zoom never starts just before a cut.
 */
/** The line the twist lands on: about 60% of the way through (scriptCheck.ts `twistLine`). */
export const twistLineOf = (lines: number): number => Math.max(1, Math.round((lines - 1) * 0.6));
/** S41.7 (E41, #94): the pattern interrupt at the twist starts this long after the line's cut. */
export const TWIST_DELAY = 0.15;

export function editDecisions(timing: Timing, style: EditStyle): EditDecisions {
  if (!style.pro) return { style: style.id, beats: [] };
  const [lo, hi] = style.pacing.interrupt;
  const base = (lo + hi) / 2;
  const rhythm = style.pacing.rhythm.length ? style.pacing.rhythm : [1];
  const beats: Beat[] = [];
  const twist = twistLineOf(timing.lines.length);
  let r = 0;
  timing.lines.forEach((span, line) => {
    const start = line === 0 ? 0 : span.s;
    beats.push({ t: round(start), scale: 1, cut: true });
    let last = start;
    let zoomed = false;
    const end = timing.lines[line + 1]?.s ?? timing.duration;
    const words = timing.words.filter((x) => x.line === line && x.shown !== "");
    if (line === twist) {
      // The pattern interrupt: a quick punch on the first word after the cut's delay, so the twist lands on a visual change.
      const w = words.find((x) => x.start >= start + TWIST_DELAY);
      if (w && end - w.start >= 0.6) {
        beats.push({ t: round(w.start), scale: style.punch.scale, cut: false });
        last = w.start;
        zoomed = true;
        r++;
      }
    }
    for (const w of words) {
      const gap = Math.min(hi, Math.max(style.pacing.minGap, base * (rhythm[r % rhythm.length] ?? 1)));
      if (w.start - last < gap || end - w.start < 0.6) continue;
      zoomed = !zoomed;
      beats.push({ t: round(w.start), scale: zoomed ? style.punch.scale : 1, cut: false });
      last = w.start;
      r++;
    }
  });
  return { style: style.id, beats };
}

/** Cubic-bezier easing (x1, y1, x2, y2) at progress p in 0..1, solved for x by bisection. */
export function bezier([x1, y1, x2, y2]: readonly [number, number, number, number], p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  let low = 0;
  let high = 1;
  let s = p;
  for (let i = 0; i < 30; i++) {
    s = (low + high) / 2;
    if (at(x1, x2, s) < p) low = s;
    else high = s;
  }
  return at(y1, y2, s);
}

/**
 * The camera's zoom at time t (seconds): the last beat's scale, eased in from the one before over the style's punch
 * frames (a cut jumps), times the slow Ken Burns zoom across the line, times the hook's opening punch (from
 * hook.scale down to 1 over hook.frames).
 */
export function zoomAt(
  d: EditDecisions,
  style: EditStyle,
  ease: readonly [number, number, number, number],
  t: number,
  fps: number,
  lineSpan?: { s: number; e: number },
): number {
  if (!style.pro) return 1;
  let i = -1;
  d.beats.forEach((b, k) => {
    if (b.t <= t + 1e-6) i = k;
  });
  const beat = d.beats[i];
  let scale = 1;
  if (beat) {
    const prev = d.beats[i - 1];
    const from = beat.cut || !prev ? beat.scale : prev.scale;
    const p = style.punch.frames > 0 ? Math.min(1, ((t - beat.t) * fps) / style.punch.frames) : 1;
    scale = from + (beat.scale - from) * bezier(ease, p);
  }
  if (lineSpan && style.kenBurns > 0) {
    const len = Math.max(0.5, lineSpan.e - lineSpan.s);
    scale *= 1 + style.kenBurns * Math.min(1, Math.max(0, (t - lineSpan.s) / len));
  }
  if (style.hook.frames > 0) {
    const p = Math.min(1, (t * fps) / style.hook.frames);
    scale *= style.hook.scale + (1 - style.hook.scale) * bezier([0.16, 1, 0.3, 1], p);
  }
  return scale;
}

/** The gaps between interrupts (cuts and beats), in seconds: for tests and the QA report. */
export const interruptGaps = (d: EditDecisions): number[] => d.beats.slice(1).map((b, i) => round(b.t - (d.beats[i] as Beat).t));

/** A caption word to emphasize: a number, an ALL-CAPS word (2+ letters) or the line's cue word. */
export function isEmphasis(shown: string, cueWord?: string): boolean {
  const bare = shown.replace(/[^\p{L}\p{N}%$₹]/gu, "");
  if (!bare) return false;
  if (/\p{N}/u.test(bare)) return true;
  if (bare.length >= 2 && /^\p{Lu}+$/u.test(bare)) return true;
  return !!cueWord && cueWord.length >= 3 && bare.toLowerCase() === cueWord.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
}
