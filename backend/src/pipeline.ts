// Runs steps in order on one run file: resume, failure handling, notifications.
import { join } from "node:path";
import { overLimit, runSummary } from "./lib/costs.ts";
import { ClaudeError, pinWriter } from "./lib/llm.ts";
import { PROVIDERS, type Provider } from "./lib/schemas.ts";
import { withLock } from "./lib/lock.ts";
import { completedEvent, stageEvent } from "./lib/pipelineEvents.ts";
import { ROOT, type Run, type Store } from "./lib/store.ts";
import { resolve } from "node:path";
import { changedKeys, checkpointsOf, classify, digestOf, fingerprintOf, measure, stepFiles, valueHashes, type StepCheckpoint } from "./lib/checkpoint.ts";
import { trackEvent } from "./lib/events.ts";

export type Agent = (state: Run) => Promise<void>;

export interface PipelineDeps {
  store: Store;
  agents: ReadonlyMap<string, Agent>;
  /** Tells the owner about a failure. No-op until Telegram exists (S5.4). */
  notify?: (text: string) => Promise<void>;
  /** E33: the order of this run's steps (for input fingerprints); default: the steps runPipeline was given. */
  pipe?: readonly string[];
  /** E33: the wait before a retryable failure (timeout, rate limit, outage) is tried once more; default 5 s. */
  retryDelayMs?: number;
}

/** Thrown by a step that must wait (e.g. for approval): the run stops without failing; `tick` resumes it. */
export class Paused extends Error {}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const lockPath = (store: Store) => join(store.dataDir, "run.lock");

const CLI = "npx tsx src/cli.ts";

/** The Telegram text for a failed step: what broke, and the commands that fix and resume it. */
export function failureText(step: string, error: string, runId: string): string {
  const fix = error.match(/`(npx tsx src\/cli\.ts [^`]+|claude)`/)?.[1];
  return [
    `Shorts Agent stopped at "${step}" (run ${runId}):`,
    error.slice(0, 400),
    ...(fix ? [`Fix: ${fix}`] : []),
    `Then resume with: ${CLI} run`,
    `Or redo only this step: ${CLI} step ${step}`,
  ].join("\n");
}

/** Runs one step and records the outcome. Returns false if it failed. */
/** Adds a step's time to run.timing (re-runs add up; `started` stays the first start). */
export function addTiming(run: Run, step: string, t0: number, end = Date.now()): void {
  const timing = (run.timing ?? {}) as Record<string, { started: string; ms: number }>;
  const prev = timing[step];
  timing[step] = { started: prev?.started ?? new Date(t0).toISOString(), ms: (prev?.ms ?? 0) + Math.max(0, end - t0) };
  run.timing = timing;
}

/**
 * E41 S41.2 (issue #94): steps that run side by side when they come next to each other and none is done yet.
 * `keys`: what each step writes (its checkpoint lists only those); `again`: a step run once more, alone, after the
 * group when `when` says its input changed (safety reads the script, and the fact check may have rewritten lines).
 */
export interface Together {
  steps: readonly string[];
  keys: Readonly<Record<string, readonly string[]>>;
  again?: { step: string; when: (run: Run) => boolean };
}
export const TOGETHER: readonly Together[] = [
  {
    steps: ["factcheck", "safety"],
    keys: { factcheck: ["factcheck", "script"], safety: ["safety"] },
    again: { step: "safety", when: (run) => ((run.factcheck as { rewrites?: unknown[] } | undefined)?.rewrites?.length ?? 0) > 0 },
  },
];

/** The group that starts at `steps[i]`, when all its steps follow in that order and none is done. */
export function groupAt(steps: readonly string[], i: number, done: readonly string[]): Together | null {
  for (const g of TOGETHER) if (g.steps.every((s, k) => steps[i + k] === s && !done.includes(s))) return g;
  return null;
}

/** In a group: the step leaves `current` and `done` to the group (so the steps are marked in pipeline order). */
interface Side {
  group: true;
}

async function executeOnce(run: Run, step: string, deps: PipelineDeps, side?: Side): Promise<boolean> {
  if (step === "video") {
    // limits.dailyUsd: the video step is the expensive one, so the daily cap is checked before it.
    const store = deps.store;
    const runs = store.allRuns().map((id) => (id === run.date ? run : store.runState(id)));
    const stop = overLimit(runs, store.today(), store.cfg().limits?.dailyUsd);
    if (stop) {
      run.note(`video: not started: ${stop}`);
      run.save();
      try {
        await deps.notify?.(`Shorts Agent paused before the video: ${stop}`);
      } catch (notifyError) {
        run.note(`notification failed: ${message(notifyError)}`);
      }
      return false;
    }
  }
  console.log(`> ${step}`);
  if (!side) run.current = step;
  run.failed = null;
  run.save();
  const t0 = Date.now();
  const costFrom = run.costs.length; // #22: this stage's cost lines start here
  try {
    const agent = deps.agents.get(step);
    if (!agent) throw new Error(`the "${step}" agent isn't built yet (see backlog.md)`);
    // E23: the AI this video was made with (Create → "Write with") writes all of its steps and edits.
    pinWriter(writerOf(run));
    try {
      await agent(run);
    } finally {
      pinWriter(undefined);
    }
    if (!side) run.current = null;
    addTiming(run, step, t0);
    if (!side) run.mark(step);
    stageEvent(run, step, "ok", Date.now() - t0, costFrom);
    if (completedEvent(run)) run.save();
    return true;
  } catch (e) {
    if (!side) run.current = null;
    if (e instanceof Paused) {
      addTiming(run, step, t0); // an edit's re-render is time spent making the video
      run.note(`${step}: waiting: ${e.message}`);
      stageEvent(run, step, "paused", Date.now() - t0, costFrom);
      return false;
    }
    run.failed = step;
    // Agents log the cost of calls that succeed; a failed call's cost arrives on the error.
    if (e instanceof ClaudeError) run.addCost(e.usage.usd, e.usage.ms, step, e.usage);
    run.note(`${step} FAILED: ${message(e)}`);
    stageEvent(run, step, "failed", Date.now() - t0, costFrom, message(e));
    process.exitCode = 1;
    try {
      await deps.notify?.(failureText(step, message(e), run.date));
    } catch (notifyError) {
      run.note(`notification failed: ${message(notifyError)}`);
    }
    return false;
  }
}

/** E33: the video project folder (where the voice, timing, plan and render files are). */
const videoDirOf = (store: Store) => resolve(ROOT, store.cfg().video.project ?? "video");

/**
 * E33 (issue #45): runs one step and leaves its checkpoint: attempts, times, cost, the input fingerprint, what it
 * wrote and the files it made (with checksums), or the error with its kind. A retryable failure (timeout, rate
 * limit, outage) is tried once more after a pause before the step is marked failed.
 */
async function execute(run: Run, step: string, deps: PipelineDeps, pipe: readonly string[], own?: readonly string[]): Promise<boolean> {
  const cps = checkpointsOf(run);
  const prev = cps[step];
  const side: Side | undefined = own ? { group: true } : undefined;
  const before = valueHashes(run);
  const costFrom = run.costs.length;
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  let ok = await executeOnce(run, step, deps, side);
  let attempts = (prev && !prev.replacedAt ? prev.attempts : 0) + 1;
  if (!ok && run.failed === step) {
    const why = classify(run.log.findLast((l) => l.includes(`${step} FAILED: `)) ?? "");
    if (why.kind === "retryable") {
      run.note(`${step}: ${why.reason}; trying once more`);
      trackEvent("NodeRetried", { runId: run.date, node: step, attempt: attempts + 1, auto: true });
      await new Promise((r) => setTimeout(r, deps.retryDelayMs ?? 5000));
      attempts++;
      ok = await executeOnce(run, step, deps, side);
    }
  }
  if (!ok && run.failed !== step) return false; // paused (waiting for approval or review), or not started (cost cap)
  const cp: StepCheckpoint = {
    status: ok ? "ok" : "failed",
    attempts,
    startedAt,
    finishedAt: new Date().toISOString(),
    ms: Date.now() - t0,
    // In a group the other step's cost lines land in between: count only this step's.
    costUsd: Math.round(((prev && !prev.replacedAt ? prev.costUsd : 0) + run.costs.slice(costFrom).filter((c) => !own || c.step === step).reduce((a, c) => a + c.usd, 0)) * 10000) / 10000,
    fingerprint: fingerprintOf(cps, pipe, step, run.done),
  };
  if (ok) {
    const keys = changedKeys(before, valueHashes(run)).filter((k) => !own || own.includes(k));
    const kept = prev?.keys?.filter((k) => k in run) ?? [];
    cp.keys = [...new Set([...kept, ...keys])].sort();
    cp.digest = digestOf(run, cp.keys);
    try {
      cp.files = await measure(stepFiles(run, step, { dataDir: deps.store.dataDir, videoDir: videoDirOf(deps.store) }));
    } catch {
      cp.files = [];
    }
  } else {
    const line = run.log.findLast((l) => l.includes(`${step} FAILED: `)) ?? "";
    const message = line.replace(/^.*? FAILED: /, "").slice(0, 300);
    cp.error = { message, ...classify(message) };
  }
  run.checkpoints = { ...checkpointsOf(run), [step]: cp }; // the run's own, so a step beside it keeps its checkpoint
  run.save();
  return ok;
}

/** E41 S41.2: a group's steps at once; marked done in pipeline order; then `again` alone if its input changed. */
async function executeGroup(run: Run, g: Together, deps: PipelineDeps, pipe: readonly string[]): Promise<boolean> {
  console.log(`> ${g.steps.join(" ‖ ")}`);
  run.current = g.steps[0]!;
  run.save();
  const oks = await Promise.all(g.steps.map((s) => execute(run, s, deps, pipe, g.keys[s] ?? [])));
  run.current = null;
  g.steps.forEach((s, i) => oks[i] && run.mark(s));
  run.save();
  if (!oks.every(Boolean)) return false;
  if (g.again && g.again.when(run)) {
    run.note(`${g.again.step}: checking again on the rewritten script`);
    run.done = run.done.filter((s) => s !== g.again!.step);
    return execute(run, g.again.step, deps, pipe);
  }
  return true;
}

/** Runs the steps that aren't done yet, in order, and stops at the first failure. */
export function runPipeline(steps: readonly string[], id: string, deps: PipelineDeps): Promise<Run> {
  return withLock(lockPath(deps.store), async () => {
    const run = deps.store.runState(id);
    const last = run.done.at(-1);
    console.log(`Run ${id}${last ? ` (resuming after ${last})` : ""}`);
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]!;
      if (run.done.includes(step)) continue;
      const g = groupAt(steps, i, run.done);
      if (g) {
        if (!(await executeGroup(run, g, deps, deps.pipe ?? steps))) return run;
        i += g.steps.length - 1;
        continue;
      }
      if (!(await execute(run, step, deps, deps.pipe ?? steps))) return run;
    }
    const summary = runSummary(run);
    if (run.log.at(-1)?.endsWith(summary) !== true) {
      run.note(summary);
      run.save();
    }
    console.log(`Done. Claude ${summary} (API list price).`);
    return run;
  });
}

/** Runs one step even if it's already done. If it fails, the next `run` retries it. */
export function runStep(step: string, id: string, deps: PipelineDeps): Promise<Run> {
  return withLock(lockPath(deps.store), async () => {
    const run = deps.store.runState(id);
    run.done = run.done.filter((s) => s !== step);
    await execute(run, step, deps, deps.pipe ?? [step]);
    return run;
  });
}

/** E23: the run's own writer ({ provider, model } from `run --writer`), if it has a valid one. */
export function writerOf(run: object): { provider: Provider; model: string } | undefined {
  const w = (run as { writer?: unknown }).writer;
  if (!w || typeof w !== "object") return undefined;
  const { provider, model } = w as { provider?: unknown; model?: unknown };
  return (PROVIDERS as readonly unknown[]).includes(provider) && typeof model === "string" && model ? { provider: provider as Provider, model } : undefined;
}
