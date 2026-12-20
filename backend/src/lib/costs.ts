// Claude usage from run files: today, the last 7 days, per-step averages, and the daily limit. Pure functions.

export interface CostRun {
  date: string; // run id: YYYY-MM-DD or YYYY-MM-DD-n
  costUsd: number;
  costs: { step: string; usd: number; ms: number }[];
}

const day = (runId: string) => runId.slice(0, 10);
const money = (n: number) => `$${n.toFixed(2)}`;

/** Spend on one calendar day, across all of that day's runs. */
export function spentOn(runs: CostRun[], date: string): number {
  return runs.filter((r) => day(r.date) === date).reduce((s, r) => s + r.costUsd, 0);
}

/** The 7 days ending on `today` (inclusive). */
export function lastWeek(runs: CostRun[], today: string): number {
  const end = Date.parse(`${today}T00:00:00Z`);
  return runs.filter((r) => {
    const d = Date.parse(`${day(r.date)}T00:00:00Z`);
    return d <= end && end - d < 7 * 86_400_000;
  }).reduce((s, r) => s + r.costUsd, 0);
}

/** Average cost and duration per step, over runs where the step called Claude. */
export function perStep(runs: CostRun[]): { step: string; avgUsd: number; avgSec: number; runs: number }[] {
  const by = new Map<string, { usd: number; ms: number; runs: Set<string> }>();
  for (const r of runs)
    for (const c of r.costs) {
      const g = by.get(c.step) ?? { usd: 0, ms: 0, runs: new Set<string>() };
      g.usd += c.usd;
      g.ms += c.ms;
      g.runs.add(r.date);
      by.set(c.step, g);
    }
  return [...by]
    .map(([step, g]) => ({ step, avgUsd: g.usd / g.runs.size, avgSec: Math.round(g.ms / g.runs.size / 1000), runs: g.runs.size }))
    .sort((a, b) => b.avgUsd - a.avgUsd);
}

/** The `status` block. */
export function costReport(runs: CostRun[], today: string): string[] {
  const lines = [`Claude cost: today ${money(spentOn(runs, today))} | last 7 days ${money(lastWeek(runs, today))} | all runs ${money(runs.reduce((s, r) => s + r.costUsd, 0))}`];
  const steps = perStep(runs);
  if (steps.length) lines.push(`  per step (average per run): ${steps.map((s) => `${s.step} ${money(s.avgUsd)} ${s.avgSec}s`).join(" | ")}`);
  return lines;
}

/** The line every run ends with. */
export function runSummary(run: CostRun): string {
  const calls = run.costs.filter((c) => c.step !== "images").length; // E42: pictures are fal.ai's, not Claude's
  const secs = Math.round(run.costs.reduce((s, c) => s + c.ms, 0) / 1000);
  const top = perStep([run]).slice(0, 3).map((s) => `${s.step} ${money(s.avgUsd)}`).join(", ");
  return `cost: ${money(run.costUsd)} over ${calls} Claude call${calls === 1 ? "" : "s"}, ${secs}s${top ? ` (${top})` : ""}`;
}

/** Null when under the limit (or no limit), else the reason to stop. */
export function overLimit(runs: CostRun[], today: string, dailyUsd: number | undefined): string | null {
  if (dailyUsd === undefined) return null;
  const spent = spentOn(runs, today);
  return spent >= dailyUsd ? `today's Claude spend ${money(spent)} reached limits.dailyUsd ${money(dailyUsd)}; the video step waits until tomorrow (or raise the limit)` : null;
}
