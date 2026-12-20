// #22: what a run tells New Relic: each stage as it ends, and the video's outcome once (pure shaping + trackEvent).
import { trackEvent } from "./events.ts";
import type { SubTiming } from "./timings.ts";

interface CostLine {
  step: string;
  usd: number;
  ms: number;
  provider?: string;
  model?: string;
  fallback?: boolean;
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

export function stageEvent(run: RunLike, step: string, status: "ok" | "failed" | "paused", durationMs: number, costFrom: number, error?: string) {
  trackEvent("VideoStageCompleted", { runId: run.date, stage: step, status, durationMs, ...stageCost(run, step, costFrom) });
  if (status === "failed") trackEvent("VideoGenerationFailed", { runId: run.date, stage: step, error: error?.split("\n")[0]?.slice(0, 200) });
}

/** S41.1: a step's time ("total") and each sub-step and AI call it timed. */
export function timedEvents(run: RunLike, step: string, ms: number, subs: SubTiming[]): void {
  trackEvent("StepTimed", { runId: run.date, step, subStep: "total", durationMs: ms });
  for (const s of subs)
    trackEvent("StepTimed", {
      runId: run.date,
      step,
      subStep: s.sub,
      durationMs: s.ms,
      provider: s.provider,
      model: s.model,
      tokensIn: s.tokensIn,
      tokensOut: s.tokensOut,
      cachedTokens: s.cachedTokens,
      cacheHit: s.cachedTokens === undefined ? undefined : s.cachedTokens > 0,
      ok: s.ok ?? true,
    });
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
  trackEvent("StepTimed", { runId: run.date, step: "all", subStep: "total", durationMs }); // S41.1: the video's total
  run.tracked = { ...flags, completed: true };
  return true;
}
