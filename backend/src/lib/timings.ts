// E41 S41.1 (issue #94): where a video's time goes. Steps already leave run.timing (pipeline.ts) and
// run.checkpoints; sub-steps (voice, scene plan, sheet, render, frame check, cover still) leave run.subTiming
// through `timed()`, and every AI call leaves a cost line with its ms, model and tokens. `timingsReport()` turns the
// last N runs into one table (median and p90 per step, sub-step and AI call) with the critical path marked; the
// `timings` command prints it. Pure, except `timed()`, which records on the run and sends StepTimed.
import { trackEvent } from "./events.ts";

export interface SubTiming {
  ms: number;
  n: number;
}

interface RunTimes {
  date: string;
  timing?: unknown;
  subTiming?: unknown;
  costs?: { step: string; ms: number; model?: string; label?: string; tokens?: number; cached?: number }[];
}

/**
 * Steps (and sub-steps) that run side by side: only the longest of a group is on the critical path.
 * S41.2: factcheck ‖ safety (pipeline.ts) and the voice ‖ scene plan (agents/video.ts).
 */
export const PARALLEL: readonly (readonly string[])[] = [
  ["factcheck", "safety"],
  ["video.voice", "video.plan"],
];

/** A video's time: its steps' time, where a parallel group counts only its longest step. */
export function wallMs(timing: unknown): number {
  const t = (timing ?? {}) as Record<string, { ms?: number }>;
  const ms = (k: string) => (typeof t[k]?.ms === "number" ? t[k]!.ms! : 0);
  let total = Object.keys(t).reduce((s, k) => s + ms(k), 0);
  for (const g of PARALLEL) if (g.every((k) => !k.includes("."))) total -= g.reduce((s, k) => s + ms(k), 0) - Math.max(...g.map(ms));
  return total;
}

/** Times one sub-step (`<step>.<part>`), adds it to run.subTiming (re-runs add up) and sends StepTimed. */
export async function timed<T>(run: { date: string; subTiming?: unknown }, key: string, fn: () => Promise<T> | T): Promise<T> {
  const t0 = Date.now();
  try {
    return await fn();
  } finally {
    const ms = Date.now() - t0;
    const all = { ...((run.subTiming ?? {}) as Record<string, SubTiming>) };
    const prev = all[key];
    all[key] = { ms: (prev?.ms ?? 0) + ms, n: (prev?.n ?? 0) + 1 };
    run.subTiming = all;
    const [step, ...rest] = key.split(".");
    trackEvent("StepTimed", { runId: run.date, step, subStep: rest.join(".") || undefined, durationMs: ms });
  }
}

export interface Row {
  /** "research", "video.voice", or "factcheck · fact-checking 9 lines on the web" for an AI call. */
  name: string;
  kind: "step" | "sub" | "ai";
  runs: number;
  medianMs: number;
  p90Ms: number;
  /** AI calls: how many per run (median) and the share of input tokens read from the provider's cache. */
  calls?: number;
  cacheHitPct?: number;
  critical: boolean;
}

export interface Report {
  runs: number;
  /** Median total per video (its steps' time; a parallel group counts its longest step). */
  totalMedianMs: number;
  rows: Row[];
}

const pct = (xs: number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]!;
};
const median = (xs: number[]) => pct(xs, 50);

const stepMs = (r: RunTimes) => Object.entries((r.timing ?? {}) as Record<string, { ms?: number }>).filter(([, t]) => typeof t?.ms === "number") as [string, { ms: number }][];

/** The report over runs that made at least one timed step (newest `last` of them). `order` = the pipeline's steps. */
export function timingsReport(all: readonly RunTimes[], order: readonly string[], last = 20): Report {
  const runs = all.filter((r) => stepMs(r).length).sort((a, b) => a.date.localeCompare(b.date, "en", { numeric: true })).slice(-last);
  const steps = new Map<string, number[]>();
  const subs = new Map<string, number[]>();
  const calls = new Map<string, { ms: number[]; perRun: number[]; tokens: number; cached: number }>();
  const totals: number[] = [];
  for (const r of runs) {
    for (const [s, t] of stepMs(r)) (steps.get(s) ?? steps.set(s, []).get(s)!).push(t.ms);
    totals.push(wallMs(r.timing));
    for (const [k, t] of Object.entries((r.subTiming ?? {}) as Record<string, SubTiming>)) if (typeof t?.ms === "number") (subs.get(k) ?? subs.set(k, []).get(k)!).push(t.ms);
    const perRun = new Map<string, number>();
    for (const c of r.costs ?? []) {
      const key = `${c.step} · ${c.label ?? "AI call"}`;
      const e = calls.get(key) ?? calls.set(key, { ms: [], perRun: [], tokens: 0, cached: 0 }).get(key)!;
      e.ms.push(c.ms);
      e.tokens += c.tokens ?? 0;
      e.cached += c.cached ?? 0;
      perRun.set(key, (perRun.get(key) ?? 0) + 1);
    }
    for (const [k, n] of perRun) calls.get(k)!.perRun.push(n);
  }
  // The critical path: every step and sub-step, except the shorter members of a parallel group.
  const med = new Map<string, number>([...steps, ...subs].map(([k, v]) => [k, median(v)]));
  const offPath = new Set<string>();
  for (const g of PARALLEL) {
    const present = g.filter((k) => med.has(k));
    const longest = present.reduce<string | null>((a, k) => (a === null || med.get(k)! > med.get(a)! ? k : a), null);
    for (const k of present) if (k !== longest) offPath.add(k);
  }
  const rank = (name: string) => {
    const i = order.indexOf(name.split(/[ .]/)[0]!);
    return i < 0 ? order.length : i;
  };
  const rows: Row[] = [
    ...[...steps].map(([name, v]): Row => ({ name, kind: "step", runs: v.length, medianMs: median(v), p90Ms: pct(v, 90), critical: !offPath.has(name) })),
    ...[...subs].map(([name, v]): Row => ({ name, kind: "sub", runs: v.length, medianMs: median(v), p90Ms: pct(v, 90), critical: !offPath.has(name) && !offPath.has(name.split(".")[0]!) })),
    ...[...calls].map(([name, e]): Row => ({
      name,
      kind: "ai",
      runs: e.perRun.length,
      medianMs: median(e.ms),
      p90Ms: pct(e.ms, 90),
      calls: median(e.perRun),
      ...(e.tokens ? { cacheHitPct: Math.round((e.cached / e.tokens) * 100) } : {}),
      critical: !offPath.has(name.split(" ")[0]!),
    })),
  ];
  const kindRank = { step: 0, sub: 1, ai: 2 } as const;
  rows.sort((a, b) => rank(a.name) - rank(b.name) || kindRank[a.kind] - kindRank[b.kind] || b.medianMs - a.medianMs);
  return { runs: runs.length, totalMedianMs: median(totals), rows };
}

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** The report as a plain table for the terminal (and docs/perf/baseline.md). */
export function formatReport(r: Report): string {
  if (!r.runs) return "No timed runs yet: make a video (npm run cli -- run), then run `timings` again.";
  const head = `| Step / part | Runs | Median | p90 | Calls | Cache hit | Critical |\n|---|---|---|---|---|---|---|`;
  const lines = r.rows.map((x) => {
    const name = x.kind === "step" ? `**${x.name}**` : x.kind === "sub" ? `↳ ${x.name}` : `↳ AI: ${x.name}`;
    return `| ${name} | ${x.runs} | ${secs(x.medianMs)} | ${secs(x.p90Ms)} | ${x.calls ?? ""} | ${x.cacheHitPct === undefined ? "" : `${x.cacheHitPct}%`} | ${x.critical ? "●" : ""} |`;
  });
  return [`Last ${r.runs} video(s): median total ${secs(r.totalMedianMs)} (● = on the critical path)`, "", head, ...lines].join("\n");
}
