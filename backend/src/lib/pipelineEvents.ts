// #22: what a run tells New Relic: each stage as it ends, and the video's outcome once (pure shaping + trackEvent).
import { trackEvent } from "./events.ts";

interface CostLine {
  step: string;
  usd: number;
  ms: number;
  provider?: string;
  model?: string;
  fallback?: boolean;
  label?: string;
  tokens?: number;
  cached?: number;
}
export interface RunLike {
  date: string;
  done: string[];
  costs: CostLine[];
  costUsd: number;
  [k: string]: unknown;
}

const round = (n: number) => Math.round(n * 10_000) / 10_000;

/** A stage's cost and the AI that did it, from the cost lines it added. */
export function stageCost(run: RunLike, step: string, fromIndex: number) {
  const lines = run.costs.slice(fromIndex).filter((c) => c.step === step);
  const last = lines.at(-1);
  return { costUsd: round(lines.reduce((s, c) => s + c.usd, 0)), provider: last?.provider ?? (last ? "claude" : undefined), model: last?.model, fallback: lines.some((c) => c.fallback) };
}

/** VideoCostRecorded's breakdown: the main steps, the rest as "other". */
export function costBreakdown(run: RunLike) {
  const by = (step: string) => round(run.costs.filter((c) => c.step === step).reduce((s, c) => s + c.usd, 0));
  const named = ["research", "script", "factcheck", "safety", "video"] as const;
  const known = named.reduce((s, k) => s + by(k), 0);
  return {
    runId: run.date,
    totalUsd: round(run.costUsd),
    researchUsd: by("research"),
    scriptUsd: by("script"),
    factcheckUsd: by("factcheck"),
    safetyUsd: by("safety"),
    videoUsd: by("video"),
    otherUsd: round(Math.max(0, run.costUsd - known)),
    calls: run.costs.length,
  };
}

/** E41 S41.1: StepTimed for a stage (its AI tokens summed) and for each AI call it made (subStep = the call's label). */
export function timedEvents(run: RunLike, step: string, durationMs: number, costFrom: number) {
  const lines = run.costs.slice(costFrom).filter((c) => c.step === step);
  const tokens = lines.reduce((s, c) => s + (c.tokens ?? 0), 0);
  const cached = lines.reduce((s, c) => s + (c.cached ?? 0), 0);
  trackEvent("StepTimed", { runId: run.date, step, durationMs, model: lines.at(-1)?.model, ...(tokens ? { tokens, cachedTokens: cached, cacheHit: cached > 0 } : {}) });
  for (const c of lines)
    trackEvent("StepTimed", { runId: run.date, step, subStep: c.label ?? "AI call", durationMs: c.ms, model: c.model, ...(c.tokens ? { tokens: c.tokens, cachedTokens: c.cached ?? 0, cacheHit: (c.cached ?? 0) > 0 } : {}) });
}

export function stageEvent(run: RunLike, step: string, status: "ok" | "failed" | "paused", durationMs: number, costFrom: number, error?: string) {
  trackEvent("VideoStageCompleted", { runId: run.date, stage: step, status, durationMs, ...stageCost(run, step, costFrom) });
  if (status === "failed") trackEvent("VideoGenerationFailed", { runId: run.date, stage: step, error: error?.split("\n")[0]?.slice(0, 200) });
  timedEvents(run, step, durationMs, costFrom);
}

/** Once per run, when its video is made (the cover step done): the outcome and its cost. */
export function completedEvent(run: RunLike): boolean {
  const flags = (run.tracked ?? {}) as { completed?: boolean };
  if (flags.completed || !run.done.includes("cover")) return false;
  const timing = (run.timing ?? {}) as Record<string, { ms: number }>;
  const durationMs = Object.values(timing).reduce((s, t) => s + (t.ms ?? 0), 0);
  const tpl = run.template as { id?: string; category?: string | null } | undefined;
  const settings = run.settings as { language?: string } | undefined;
  const safety = run.safety as { verdict?: string } | undefined;
  trackEvent("VideoGenerationCompleted", { runId: run.date, durationMs, costUsd: round(run.costUsd), layout: typeof run.layout === "string" ? run.layout : "reel", language: settings?.language, template: tpl?.id, category: tpl?.category ?? undefined, safety: safety?.verdict });
  trackEvent("VideoCostRecorded", costBreakdown(run));
  trackEvent("StepTimed", { runId: run.date, step: "total", durationMs }); // E41: the total per video
  run.tracked = { ...flags, completed: true };
  return true;
}
