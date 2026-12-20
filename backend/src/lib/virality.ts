// S41.7 (E41, issue #94): the virality score. Five parts of 20: hook, pacing, clarity, emotion, shareability. Pacing
// and the hook's timing are measured here from the voice timing; the other four come from one cheap AI call
// (agents/virality.ts). Guidance only: it never blocks a video. Pure (no store, no clock).
import type { Timing } from "../../video/src/types.ts";

/** A visual change at least every 4 s (the editing's punch-in cap) and never more often than every 1.5 s. */
export const CUT_BAND = { min: 1.5, max: 4 } as const;
/** Silence between two lines longer than this counts as dead air. */
export const DEAD_AIR = 0.4;
/** The first line must start speaking by this second (the hook is on screen and spoken in the first second). */
export const HOOK_BY = 1;

export interface PaceReport {
  /** 0–20: the share of visual changes inside the band, minus 2 per dead-air gap. */
  score: number;
  /** Visual changes (one per line). */
  changes: number;
  /** Changes inside the band. */
  inBand: number;
  /** Silences over DEAD_AIR between lines. */
  deadAir: number;
  /** The longest hold with no visual change, in seconds, and the line it is on (1-based). */
  longestHold: { seconds: number; line: number };
  hookOnTime: boolean;
}

export interface Virality {
  total: number;
  hook: number;
  pacing: number;
  clarity: number;
  emotion: number;
  shareability: number;
  /** 1–3 fixes: measured ones first, then the AI's. */
  fixes: string[];
  pace: Omit<PaceReport, "score">;
  at: string;
}

/** Pacing from the voice timing: one visual change per line. Empty timing → score 0. */
export function paceOf(t: Pick<Timing, "lines" | "duration">): PaceReport {
  const lines = t.lines;
  if (!lines.length || t.duration <= 0) return { score: 0, changes: 0, inBand: 0, deadAir: 0, longestHold: { seconds: 0, line: 0 }, hookOnTime: false };
  const holds = lines.map((l, i) => ({ seconds: (i + 1 < lines.length ? lines[i + 1]!.s : t.duration) - l.s, line: i + 1 }));
  const inBand = holds.filter((h) => h.seconds >= CUT_BAND.min && h.seconds <= CUT_BAND.max).length;
  let deadAir = 0;
  for (let i = 0; i + 1 < lines.length; i++) if (lines[i + 1]!.s - lines[i]!.e > DEAD_AIR) deadAir++;
  const longest = holds.reduce((a, b) => (b.seconds > a.seconds ? b : a));
  const score = Math.max(0, Math.min(20, Math.round((inBand / holds.length) * 20) - 2 * deadAir));
  return { score, changes: holds.length, inBand, deadAir, longestHold: { seconds: round1(longest.seconds), line: longest.line }, hookOnTime: lines[0]!.s <= HOOK_BY };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The fixes the measurements call for (specific, short). */
export function measuredFixes(p: PaceReport): string[] {
  const out: string[] = [];
  if (!p.hookOnTime) out.push("Start speaking in the first second: cut the silence before the first word.");
  if (p.longestHold.seconds > CUT_BAND.max) out.push(`Line ${p.longestHold.line} holds for ${p.longestHold.seconds} s with no visual change: split it or add a punch-in.`);
  if (p.deadAir) out.push(`Cut ${p.deadAir} pause${p.deadAir === 1 ? "" : "s"} over 0.4 s between lines.`);
  return out;
}

/** 1–3 fixes: the measured ones first, then the AI's, without repeats. */
export function mergeFixes(measured: string[], ai: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const f of [...measured, ...ai]) {
    const key = f.trim().toLowerCase();
    if (!key || seen.has(key) || out.length >= 3) continue;
    seen.add(key);
    out.push(f.trim());
  }
  return out;
}

/** The total: the five parts added (0–100). */
export const totalOf = (v: Pick<Virality, "hook" | "pacing" | "clarity" | "emotion" | "shareability">): number => v.hook + v.pacing + v.clarity + v.emotion + v.shareability;
