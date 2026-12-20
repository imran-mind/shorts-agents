// S41.2 (issue #94): work started early, beside a slower step, and picked up by the step that needs it.
// The safety check's AI call runs while the fact check works; the title/caption/tags run while the video is made.
// The result is used only if its inputs (the key) are still the same when the step runs; otherwise the step asks
// again. Either way its cost is recorded on the step that picks it up, so each step's cost stays its own.
// Kept in memory only: a step run in a later process simply does the work itself.
import { createHash } from "node:crypto";
import { ClaudeError } from "./llm.ts";
import { stable } from "./checkpoint.ts";
import type { CostWho, Provider } from "./schemas.ts";
import type { Run } from "./store.ts";

type Cost = [usd: number, ms: number, who?: CostWho | Provider];
type Settled<T> = { ok: true; value: T; costs: Cost[] } | { ok: false; error: string; costs: Cost[] };
interface Entry {
  key: string;
  /** The step that uses it (its cost is recorded there, used or not). */
  step: string;
  done: Promise<Settled<unknown>>;
}

const pending = new Map<string, Entry>();
const slot = (runId: string, name: string) => `${runId}:${name}`;

/** A short key for what the early work was made from. */
export const earlyKey = (inputs: unknown): string => createHash("sha256").update(stable(inputs)).digest("hex").slice(0, 32);

/**
 * Starts `work` now (it records its costs through `addCost`, not on the run). Never throws and never rejects: a
 * failure is kept and the step then does the work itself. A second start for the same run and name replaces the first.
 */
export function startEarly<T>(runId: string, name: string, step: string, key: string, work: (addCost: (...c: Cost) => void) => Promise<T>): void {
  const costs: Cost[] = [];
  const done = (async (): Promise<Settled<unknown>> => {
    try {
      return { ok: true, value: await work((...c) => costs.push(c)), costs };
    } catch (e) {
      if (e instanceof ClaudeError) costs.push([e.usage.usd, e.usage.ms, e.usage]);
      return { ok: false, error: e instanceof Error ? e.message : String(e), costs };
    }
  })();
  pending.set(slot(runId, name), { key, step, done });
}

/** Whether early work is waiting for this run and name. */
export const hasEarly = (runId: string, name: string): boolean => pending.has(slot(runId, name));

/**
 * Picks up the early work for `name`: waits for it, records its costs on `step`, and returns its value when it
 * succeeded with the same key; else undefined (the caller does the work). Nothing waiting → undefined at once.
 */
export async function takeEarly<T>(run: Run, name: string, key: string, step: string): Promise<T | undefined> {
  const entry = pending.get(slot(run.date, name));
  if (!entry) return undefined;
  pending.delete(slot(run.date, name));
  const got = await entry.done;
  for (const [usd, ms, who] of got.costs) run.addCost(usd, ms, step, who);
  if (!got.ok) {
    run.note(`${step}: the early ${name} failed (${got.error.split("\n")[0]!.slice(0, 120)}); doing it now`);
    return undefined;
  }
  if (entry.key !== key) {
    run.note(`${step}: the early ${name} no longer matches what it was made from; doing it again`);
    return undefined;
  }
  return got.value as T;
}

/**
 * Early work for this run that no step picked up (the run stopped first): waits for it and records what it cost on
 * the step it was for, so no spend is lost. pipeline.ts calls it when a run stops.
 */
export async function settleEarly(run: Run): Promise<void> {
  for (const [k, entry] of [...pending]) {
    if (!k.startsWith(`${run.date}:`)) continue;
    pending.delete(k);
    const got = await entry.done;
    for (const [usd, ms, who] of got.costs) run.addCost(usd, ms, entry.step, who);
    if (got.costs.length) run.note(`${entry.step}: an early ${k.slice(run.date.length + 1)} was not used (the run stopped first)`);
  }
}

/** Forgets every early result (tests). */
export function clearEarly(): void {
  pending.clear();
}
