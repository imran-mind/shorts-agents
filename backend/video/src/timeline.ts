// Pure timing logic for episodes: which line and word are active, caption phrases, cue times, chapters.
// No React here, so the main package's tests can cover it.
import type { Timing, TimedWord } from "./types.ts";

export const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The line being spoken (or just spoken) at time t: the last line that has started; line 0 before that. */
export function lineAt(timing: Timing, t: number): number {
  let current = 0;
  timing.lines.forEach((span, i) => {
    if (span.s <= t + 0.02) current = i;
  });
  return current;
}

/** A caption unit: one shown word, timed from its first spoken word to its last. */
export type Unit = { shown: string; start: number; end: number };

/** The words of a line as caption units ("A P I" spoken → one "API" unit). */
export function unitsOf(words: TimedWord[], line: number): Unit[] {
  const units: Unit[] = [];
  for (const w of words.filter((x) => x.line === line)) {
    const last = units.at(-1);
    if (w.shown === "" && last) last.end = w.end;
    else units.push({ shown: w.shown || w.text, start: w.start, end: w.end });
  }
  return units;
}

/** Units grouped into phrases of at most `max`, breaking after sentence punctuation. */
export function phrases(units: Unit[], max = 6): Unit[][] {
  const out: Unit[][] = [];
  let cur: Unit[] = [];
  for (const u of units) {
    cur.push(u);
    if (cur.length >= max || /[.!?:;,]$/.test(u.shown)) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  // Avoid a lonely last word: move it onto the phrase before when that stays short enough.
  const lastTwo = out.slice(-2);
  if (out.length >= 2 && lastTwo[1]?.length === 1 && (lastTwo[0]?.length ?? 0) < max + 1 && !/[.!?]$/.test(lastTwo[0]?.at(-1)?.shown ?? "")) {
    const tail = out.pop() as Unit[];
    out.at(-1)?.push(...tail);
  }
  return out;
}

/** What the captions show at time t: the phrase, and the index of the highlighted unit in it (-1 for none yet). */
export function captionAt(timing: Timing, t: number, max = 6): { phrase: Unit[]; active: number } {
  const groups = phrases(unitsOf(timing.words, lineAt(timing, t)), max);
  if (!groups.length) return { phrase: [], active: -1 };
  let g = 0;
  groups.forEach((p, i) => {
    if ((p[0]?.start ?? Infinity) <= t + 0.02) g = i;
  });
  const phrase = groups[g] as Unit[];
  let active = -1;
  phrase.forEach((u, i) => {
    if (u.start <= t + 0.02) active = i;
  });
  return { phrase, active };
}

/** Seconds at which the line says its cue word (matched loosely), or a beat after the line starts. */
export function cueTime(timing: Timing, line: number, cueWord: string | undefined): number {
  const span = timing.lines[line];
  const start = span?.s ?? 0;
  if (cueWord) {
    const target = norm(cueWord);
    const words = timing.words.filter((w) => w.line === line);
    const hit =
      words.find((w) => norm(w.text) === target || norm(w.shown) === target) ??
      words.find((w) => target.length >= 3 && (norm(w.shown).includes(target) || norm(w.text).startsWith(target)));
    if (hit) return hit.start;
  }
  return start + 0.3;
}

/** Chapter label per line for the "chapters" style. The twist section starts about 60% in. */
export function chapterOf(line: number, lineCount: number): string {
  const twist = Math.round(lineCount * 0.6);
  if (line === 0) return "Watch this";
  if (line <= 2) return "The problem";
  if (line < twist) return "How it works";
  return "The catch";
}

export const MUSIC = { under: 0.07, gaps: 0.16, fadeIn: 0.6, fadeOut: 1.5, pad: 0.15 } as const;

/** Music volume at time t: ducked under the voice, louder in pauses, faded in and out. */
export function musicVolume(timing: Timing, t: number, total: number): number {
  const speaking = timing.lines.some((l) => t >= l.s - MUSIC.pad && t <= l.e + MUSIC.pad);
  const base = speaking ? MUSIC.under : MUSIC.gaps;
  const fade = Math.min(1, Math.max(0, t / MUSIC.fadeIn), Math.max(0, (total - t) / MUSIC.fadeOut));
  return base * fade;
}
