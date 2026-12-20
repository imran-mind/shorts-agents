// S41.6 (E41, issue #94): the time left on a video. The longest chain of steps still to do, each step timed by its
// median over recent timed runs; a running step counts only what it has left (its median less the time it has run).
// Pure: no store or clock reads (the caller passes `now`). Steps without a median count as 0.
import { nodesOf } from "./nodes.ts";

export interface TimeLeftInput {
  /** The run's steps in pipeline order (run.pipeline). */
  steps: readonly string[];
  done: readonly string[];
  /** Steps running now, and when each started (ms since the epoch). */
  runningSince: Readonly<Record<string, number>>;
  /** Median time per step (ms). */
  medians: Readonly<Record<string, number>>;
  now: number;
}

export function timeLeftMs(i: TimeLeftInput): number {
  const needs = Object.fromEntries(nodesOf([...i.steps]).map((n) => [n.id, n.needs]));
  const finish = new Map<string, number>(); // ms from now until each step is finished
  for (const s of i.steps) {
    if (i.done.includes(s)) {
      finish.set(s, 0);
      continue;
    }
    const median = i.medians[s] ?? 0;
    const since = i.runningSince[s];
    const own = since !== undefined ? Math.max(0, median - (i.now - since)) : median;
    const after = Math.max(0, ...(needs[s] ?? []).map((d) => finish.get(d) ?? 0));
    finish.set(s, own + after);
  }
  return Math.max(0, ...finish.values());
}
