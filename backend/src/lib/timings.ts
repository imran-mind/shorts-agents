// S41.1 (E41, issue #94): where a video's time goes. While a step runs, `timed()` and every AI call add a sub-step
// line (what, how long, when it started, and for AI calls the model, tokens and cache hits); the pipeline saves them
// on the run as `run.subTimings[step]` and sends one StepTimed event each. `timingsReport()` turns the last runs into a
// table per step and sub-step with the critical path marked (`npm run cli -- timings`).

import { AsyncLocalStorage } from "node:async_hooks";

/** One timed piece of a step. `at` is ms since the step started; `in` is the sub-step it ran inside (AI calls). */
export interface SubTiming {
  sub: string;
  ms: number;
  at: number;
  in?: string;
  provider?: string;
  model?: string;
  tokensIn?: number;
  tokensOut?: number;
  cachedTokens?: number;
  ok?: boolean;
}

/** What an AI call reports (lib/llm.ts Usage). */
export interface CallUsage {
  ms: number;
  provider?: string;
  model?: string;
  tokensIn?: number;
  tokensOut?: number;
  cachedTokens?: number;
}

interface Scope {
  t0: number;
  subs: SubTiming[];
  open: string[];
}
let global: Scope | null = null;
/** S41.3: each step running at once collects its own sub-steps (the scope follows its async work). */
const scopes = new AsyncLocalStorage<Scope>();
const scope = (): Scope | null => scopes.getStore() ?? global;

/** Starts collecting a step's sub-steps outside a scope (one step at a time). */
export function beginSubTimings(t0 = Date.now()): void {
  global = { t0, subs: [], open: [] };
}

/** Stops collecting and returns what the step recorded. */
export function endSubTimings(): SubTiming[] {
  const subs = global?.subs ?? [];
  global = null;
  return subs;
}

/** S41.3: runs one step's work with its own sub-step collection; `subs` fills as it runs (also when it throws). */
export function withSubTimings<T>(t0: number, fn: () => Promise<T>): { subs: SubTiming[]; done: Promise<T> } {
  const s: Scope = { t0, subs: [], open: [] };
  return { subs: s.subs, done: scopes.run(s, fn) };
}

function add(line: SubTiming): void {
  const current = scope();
  if (!current) return; // outside a pipeline step (an API route, a test): nothing to collect
  current.subs.push(line);
}

/** Runs `fn` as the named sub-step and records its wall time (also when it throws). */
export async function timed<T>(sub: string, fn: () => Promise<T> | T): Promise<T> {
  const current = scope();
  const start = Date.now();
  const parent = current?.open.at(-1);
  current?.open.push(sub);
  try {
    return await fn();
  } finally {
    if (current) {
      const i = current.open.lastIndexOf(sub);
      if (i >= 0) current.open.splice(i, 1);
    }
    add({ sub, ms: Date.now() - start, at: start - (current?.t0 ?? start), ...(parent ? { in: parent } : {}) });
  }
}

/** One AI call (ask/work, each attempt): its time, model, tokens and cache hits. */
export function noteLlm(label: string | undefined, usage: CallUsage, ok = true): void {
  const current = scope();
  if (!current) return;
  const end = Date.now();
  const parent = current.open.at(-1);
  add({
    sub: `llm:${(label ?? "thinking").replace(/\be\d{2,}\b/g, "eNN")}`, // one row per kind of call, whatever the episode
    ms: usage.ms,
    at: Math.max(0, end - usage.ms - current.t0),
    ...(parent ? { in: parent } : {}),
    provider: usage.provider ?? "claude",
    ...(usage.model ? { model: usage.model } : {}),
    ...(usage.tokensIn !== undefined ? { tokensIn: usage.tokensIn } : {}),
    ...(usage.tokensOut !== undefined ? { tokensOut: usage.tokensOut } : {}),
    ...(usage.cachedTokens !== undefined ? { cachedTokens: usage.cachedTokens } : {}),
    ...(ok ? {} : { ok: false }),
  });
}

// ---------- The report ----------

export interface RunTimes {
  date: string;
  timing?: unknown;
  subTimings?: unknown;
  costUsd?: unknown;
}

/** S41.8: the targets a video must meet (features.yml `performance`). */
export interface Targets {
  targetMinutes: number;
  maxCostUsd: number;
}

/** S41.8: the targets the median run missed (empty when every target is met). */
export function targetMisses(rep: TimingsReport, t: Targets): string[] {
  if (!rep.runs.length) return [];
  const out: string[] = [];
  const minutes = rep.total.medianMs / 60000;
  if (minutes > t.targetMinutes) out.push(`median total ${minutes.toFixed(1)} min is over the ${t.targetMinutes} min target`);
  if (rep.cost.n && rep.cost.medianUsd > t.maxCostUsd) out.push(`median cost $${rep.cost.medianUsd.toFixed(3)} is over the $${t.maxCostUsd} target`);
  return out;
}

export interface Stats {
  n: number;
  medianMs: number;
  p90Ms: number;
  meanMs: number;
}

export interface SubRow extends Stats {
  sub: string;
  in?: string;
  calls: number;
  model?: string;
  tokensIn?: number;
  tokensOut?: number;
  cacheHitPct?: number;
}

export interface StepRow extends Stats {
  step: string;
  sharePct: number;
  critical: boolean;
  subs: SubRow[];
}

export interface TimingsReport {
  runs: string[];
  total: Stats;
  /** S41.8: what each timed run cost (USD): count and median. */
  cost: { n: number; medianUsd: number };
  steps: StepRow[];
  criticalPath: string[];
}

export function stats(values: number[]): Stats {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return { n: 0, medianMs: 0, p90Ms: 0, meanMs: 0 };
  const at = (q: number) => v[Math.min(v.length - 1, Math.ceil(q * v.length) - 1)]!;
  const median = v.length % 2 ? v[(v.length - 1) / 2]! : (v[v.length / 2 - 1]! + v[v.length / 2]!) / 2;
  return { n: v.length, medianMs: Math.round(median), p90Ms: Math.round(at(0.9)), meanMs: Math.round(v.reduce((a, b) => a + b, 0) / v.length) };
}

/**
 * The longest chain through the steps (by median time), given what each step waits for. With no `deps` every step
 * waits for the one before it (the pipeline today), so every step is on the path; S41.3's graph passes real deps.
 */
export function criticalPath(order: string[], ms: Record<string, number>, deps?: Record<string, string[]>): string[] {
  const best = new Map<string, { total: number; prev?: string }>();
  for (const [i, s] of order.entries()) {
    const before = deps ? (deps[s] ?? []).filter((d) => best.has(d)) : i > 0 ? [order[i - 1]!] : [];
    let prev: string | undefined;
    let base = 0;
    for (const d of before) {
      const t = best.get(d)!.total;
      if (t >= base) (base = t), (prev = d);
    }
    best.set(s, { total: base + (ms[s] ?? 0), ...(prev ? { prev } : {}) });
  }
  let end: string | undefined;
  for (const [s, b] of best) if (!end || b.total >= best.get(end)!.total) end = s;
  const path: string[] = [];
  for (let s = end; s; s = best.get(s)?.prev) path.unshift(s);
  return path;
}

const stepTimes = (r: RunTimes) => (r.timing && typeof r.timing === "object" ? (r.timing as Record<string, { ms?: number }>) : {});
const subTimes = (r: RunTimes) => (r.subTimings && typeof r.subTimings === "object" ? (r.subTimings as Record<string, SubTiming[]>) : {});

/** The table from runs (newest first is fine): per step and sub-step, median / p90 / mean, share, critical path. */
export function timingsReport(runs: RunTimes[], order: readonly string[], deps?: Record<string, string[]>): TimingsReport {
  const timed = runs.filter((r) => Object.values(stepTimes(r)).some((t) => typeof t?.ms === "number" && t.ms > 0));
  const seen = new Set<string>();
  for (const r of timed) for (const s of Object.keys(stepTimes(r))) seen.add(s);
  const steps = [...order.filter((s) => seen.has(s)), ...[...seen].filter((s) => !order.includes(s)).sort()];
  const rows: StepRow[] = steps.map((step) => {
    const st = stats(timed.map((r) => stepTimes(r)[step]?.ms).filter((x): x is number => typeof x === "number"));
    const groups = new Map<string, { in?: string; perRun: number[]; calls: number; models: Map<string, number>; tin: number; tout: number; cached: number; withTokens: number }>();
    for (const r of timed) {
      const perRun = new Map<string, number>();
      for (const line of subTimes(r)[step] ?? []) {
        if (!line || typeof line.sub !== "string" || typeof line.ms !== "number") continue;
        const g = groups.get(line.sub) ?? { ...(line.in ? { in: line.in } : {}), perRun: [], calls: 0, models: new Map(), tin: 0, tout: 0, cached: 0, withTokens: 0 };
        g.calls++;
        if (line.model) g.models.set(line.model, (g.models.get(line.model) ?? 0) + 1);
        if (line.tokensIn !== undefined) {
          g.withTokens++;
          g.tin += line.tokensIn;
          g.tout += line.tokensOut ?? 0;
          g.cached += line.cachedTokens ?? 0;
        }
        groups.set(line.sub, g);
        perRun.set(line.sub, (perRun.get(line.sub) ?? 0) + line.ms);
      }
      for (const [sub, ms] of perRun) groups.get(sub)!.perRun.push(ms);
    }
    const subs: SubRow[] = [...groups].map(([sub, g]) => {
      const model = [...g.models].sort((a, b) => b[1] - a[1])[0]?.[0];
      return {
        sub,
        ...(g.in ? { in: g.in } : {}),
        ...stats(g.perRun),
        calls: g.calls,
        ...(model ? { model } : {}),
        ...(g.withTokens ? { tokensIn: Math.round(g.tin / g.withTokens), tokensOut: Math.round(g.tout / g.withTokens), cacheHitPct: g.tin ? Math.round((g.cached / g.tin) * 100) : 0 } : {}),
      };
    });
    subs.sort((a, b) => b.medianMs - a.medianMs);
    return { step, ...st, sharePct: 0, critical: false, subs };
  });
  const sum = rows.reduce((a, r) => a + r.medianMs, 0);
  for (const r of rows) r.sharePct = sum ? Math.round((r.medianMs / sum) * 100) : 0;
  const path = criticalPath(steps, Object.fromEntries(rows.map((r) => [r.step, r.medianMs])), deps);
  for (const r of rows) r.critical = path.includes(r.step);
  const totals = timed.map((r) => Object.values(stepTimes(r)).reduce((a, t) => a + (typeof t?.ms === "number" ? t.ms : 0), 0));
  const costs = timed.map((r) => (typeof r.costUsd === "number" ? r.costUsd : NaN)).filter(Number.isFinite);
  const sorted = [...costs].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  const medianUsd = !sorted.length ? 0 : sorted.length % 2 ? sorted[Math.floor(mid)]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  const cost = { n: costs.length, medianUsd };
  return { runs: timed.map((r) => r.date), total: stats(totals), cost, steps: rows, criticalPath: path };
}

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** The report as text for the terminal (and docs/perf/baseline.md). */
export function timingsText(rep: TimingsReport): string {
  if (!rep.runs.length) return "No timed runs yet: make a video (npm run cli -- run --new), then run timings again.";
  const out = [
    `Timings of ${rep.runs.length} run${rep.runs.length === 1 ? "" : "s"} (${rep.runs.at(-1)} … ${rep.runs[0]})`,
    `Total per video: median ${secs(rep.total.medianMs)} · p90 ${secs(rep.total.p90Ms)} · mean ${secs(rep.total.meanMs)}`,
    "",
    "  step / sub-step                     n   median      p90   share  calls  model / tokens in→out / cache",
  ];
  for (const s of rep.steps) {
    out.push(`${s.critical ? "★" : " "} ${s.step.padEnd(34)}${String(s.n).padStart(2)} ${secs(s.medianMs).padStart(8)} ${secs(s.p90Ms).padStart(8)} ${`${s.sharePct}%`.padStart(6)}`);
    for (const u of s.subs) {
      const name = `${u.in ? "    " : "  "}${u.sub}`;
      const extra = [u.model, u.tokensIn !== undefined ? `${u.tokensIn}→${u.tokensOut}` : "", u.cacheHitPct !== undefined ? `cache ${u.cacheHitPct}%` : ""].filter(Boolean).join(" · ");
      out.push(`  ${name.padEnd(34)}${String(u.n).padStart(2)} ${secs(u.medianMs).padStart(8)} ${secs(u.p90Ms).padStart(8)} ${"".padStart(6)} ${String(u.calls).padStart(6)}  ${extra}`);
    }
  }
  out.push("", `★ critical path: ${rep.criticalPath.join(" → ")} (today every step waits for the one before it)`);
  return out.join("\n");
}
