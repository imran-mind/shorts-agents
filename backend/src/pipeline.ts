// Runs a run's steps on one run file: as a graph (S41.3: a step starts once the steps it needs are done, up to
// MAX_PARALLEL at once), resume, failure handling, notifications.
import { join } from "node:path";
import { overLimit, runSummary } from "./lib/costs.ts";
import { ClaudeError, withWriter } from "./lib/llm.ts";
import { PROVIDERS, type Provider } from "./lib/schemas.ts";
import { withLock } from "./lib/lock.ts";
import { completedEvent, stageEvent, timedEvents } from "./lib/pipelineEvents.ts";
import { withSubTimings, type SubTiming } from "./lib/timings.ts";
import { ROOT, type Run, type Store } from "./lib/store.ts";
import { resolve } from "node:path";
import { changedKeys, checkpointsOf, classify, digestOf, fingerprintOf, measure, stable, stepFiles, valueHashes, type StepCheckpoint } from "./lib/checkpoint.ts";
import { ancestorsOf, MAX_PARALLEL, nodesOf, readyNodes, REDO_WHEN, type PipeNode } from "./lib/nodes.ts";
import { createHash } from "node:crypto";
import { trackEvent } from "./lib/events.ts";
import { settleEarly } from "./lib/early.ts";

export type Agent = (state: Run) => Promise<void>;

export interface PipelineDeps {
  store: Store;
  agents: ReadonlyMap<string, Agent>;
  /** Tells the owner about a failure. No-op until Telegram exists (S5.4). */
  notify?: (text: string) => Promise<void>;
  /** E33: the order of this run's steps (for input fingerprints); default: the steps runPipeline was given. */
  pipe?: readonly string[];
  /**
   * S41.2: starts work a later step needs beside this one (e.g. the safety check during the fact check). Called once
   * the step's writer is pinned, so the early AI calls use the video's own AI.
   */
  early?: (run: Run, step: string) => void;
  /** S41.3: at most this many steps at once (default MAX_PARALLEL; 1 runs them one by one). */
  maxParallel?: number;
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

/** S41.1: the sub-steps of a step's latest attempt (`run.subTimings[step]`). */
function saveSubTimings(run: Run, step: string, subs: SubTiming[]): void {
  const all = (run.subTimings ?? {}) as Record<string, SubTiming[]>;
  run.subTimings = { ...all, [step]: subs };
}
const subTimingsOf = (run: Run, step: string) => ((run.subTimings ?? {}) as Record<string, SubTiming[]>)[step] ?? [];

/** S41.3: the steps running now on this run (`run.running`); `run.current` stays the first of them for older readers. */
function setRunning(run: Run, step: string, on: boolean): void {
  const now = Array.isArray(run.running) ? (run.running as string[]).filter((s) => s !== step) : [];
  if (on) now.push(step);
  run.running = now;
  run.current = now[0] ?? null;
  // S41.6: when each running step started, for the time-left estimate on Video generation.
  const since = { ...((run.runningSince ?? {}) as Record<string, number>) };
  if (on) since[step] = Date.now();
  else delete since[step];
  run.runningSince = since;
}

type Outcome = "ok" | "paused" | "failed";

/**
 * S41.3: what each running step wrote at the top level of the run (set through its own view of the run), so a step's
 * checkpoint lists only its own keys while other steps run beside it.
 */
const writers = new Map<string, Map<string, Set<string>>>();
function trackedView(run: Run, step: string): Run {
  const byKey = writers.get(run.date) ?? new Map<string, Set<string>>();
  writers.set(run.date, byKey);
  return new Proxy(run, {
    set(target, key, value) {
      if (typeof key === "string") (byKey.get(key) ?? byKey.set(key, new Set()).get(key)!).add(step);
      return Reflect.set(target, key, value);
    },
    deleteProperty(target, key) {
      if (typeof key === "string") (byKey.get(key) ?? byKey.set(key, new Set()).get(key)!).add(step);
      return Reflect.deleteProperty(target, key);
    },
  });
}
/** The changed keys that are this step's: set by it, or set by no other step (a nested change). */
function ownKeys(run: Run, step: string, changed: string[]): string[] {
  const byKey = writers.get(run.date);
  return changed.filter((k) => {
    const who = byKey?.get(k);
    return !who || who.has(step) || who.size === 0;
  });
}

async function executeOnce(run: Run, step: string, deps: PipelineDeps): Promise<Outcome> {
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
      return "paused";
    }
  }
  console.log(`> ${step}`);
  setRunning(run, step, true);
  if (run.failed === step) run.failed = null;
  run.save();
  const t0 = Date.now();
  const costFrom = run.costs.length; // #22: this stage's cost lines start here (stageCost keeps this step's)
  let subs: SubTiming[] = [];
  try {
    const agent = deps.agents.get(step);
    if (!agent) throw new Error(`the "${step}" agent isn't built yet (see backlog.md)`);
    // E23: the AI this video was made with (Create → "Write with") writes all of its steps and edits; S41.3: pinned
    // for this step's own work only, so steps running beside it keep theirs. S41.1: its sub-steps and AI calls.
    const view = trackedView(run, step);
    const scoped = withSubTimings(t0, () =>
      withWriter(writerOf(run), async () => {
        try {
          deps.early?.(view, step);
        } catch (e) {
          run.note(`${step}: early work not started (${message(e)})`);
        }
        await agent(view);
      }),
    );
    subs = scoped.subs;
    try {
      await scoped.done;
    } finally {
      saveSubTimings(run, step, subs);
    }
    setRunning(run, step, false);
    addTiming(run, step, t0);
    run.mark(step);
    stageEvent(run, step, "ok", Date.now() - t0, costFrom);
    timedEvents(run, step, Date.now() - t0, subTimingsOf(run, step));
    if (completedEvent(run)) run.save();
    return "ok";
  } catch (e) {
    setRunning(run, step, false);
    if (e instanceof Paused) {
      addTiming(run, step, t0); // an edit's re-render is time spent making the video
      run.note(`${step}: waiting: ${e.message}`);
      stageEvent(run, step, "paused", Date.now() - t0, costFrom);
      return "paused";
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
    return "failed";
  }
}

/** S41.3: a short hash of what a redo-able step read (REDO_WHEN), kept on its checkpoint. */
export function inputKeyOf(run: Record<string, unknown>, step: string): string | undefined {
  const read = REDO_WHEN[step];
  return read ? createHash("sha256").update(stable(read(run))).digest("hex").slice(0, 32) : undefined;
}

/** E33: the video project folder (where the voice, timing, plan and render files are). */
const videoDirOf = (store: Store) => resolve(ROOT, store.cfg().video.project ?? "video");

/**
 * E33 (issue #45): runs one step and leaves its checkpoint: attempts, times, cost, the input fingerprint, what it
 * wrote and the files it made (with checksums), or the error with its kind. A retryable failure (timeout, rate
 * limit, outage) is tried once more after a pause before the step is marked failed.
 */
async function execute(run: Run, step: string, deps: PipelineDeps, pipe: readonly string[], nodes: readonly PipeNode[] = nodesOf(pipe)): Promise<boolean> {
  const cps = checkpointsOf(run);
  const prev = cps[step];
  const before = valueHashes(run);
  const costFrom = run.costs.length;
  const startedAt = new Date().toISOString();
  const inputKey = inputKeyOf(run, step); // S41.3: what it read when it started (a change since means a redo)
  const t0 = Date.now();
  let out = await executeOnce(run, step, deps);
  let attempts = (prev && !prev.replacedAt ? prev.attempts : 0) + 1;
  if (out === "failed") {
    const why = classify(run.log.findLast((l) => l.includes(`${step} FAILED: `)) ?? "");
    if (why.kind === "retryable") {
      run.note(`${step}: ${why.reason}; trying once more`);
      trackEvent("NodeRetried", { runId: run.date, node: step, attempt: attempts + 1, auto: true });
      await new Promise((r) => setTimeout(r, deps.retryDelayMs ?? 5000));
      attempts++;
      out = await executeOnce(run, step, deps);
    }
  }
  if (out === "paused") return false; // waiting (approval) or not started (cost cap)
  const ok = out === "ok";
  const own = run.costs.slice(costFrom).filter((c) => c.step === step); // S41.3: not the steps running beside it
  const latest = checkpointsOf(run); // other steps may have saved theirs meanwhile
  const cp: StepCheckpoint = {
    status: ok ? "ok" : "failed",
    attempts,
    startedAt,
    finishedAt: new Date().toISOString(),
    ms: Date.now() - t0,
    costUsd: Math.round(((prev && !prev.replacedAt ? prev.costUsd : 0) + own.reduce((a, c) => a + c.usd, 0)) * 10000) / 10000,
    // S41.3: from the steps it needs (directly or not), whatever ran beside it.
    fingerprint: fingerprintOf(latest, [...ancestorsOf(nodes, step), step], step, run.done),
    ...(inputKey ? { inputKey } : {}),
  };
  if (ok) {
    const keys = ownKeys(run, step, changedKeys(before, valueHashes(run)));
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
  run.checkpoints = { ...checkpointsOf(run), [step]: cp };
  run.save();
  return ok;
}

/** S41.3: how many times one step may be made again in a run because what it read changed (REDO_WHEN). */
const MAX_REDOS = 2;

/**
 * Done steps whose input changed since they ran (the fact check rewrote the script the safety check read): they
 * leave `done` so the graph makes them again, at most MAX_REDOS times each.
 */
function redoStale(run: Run, nodes: readonly PipeNode[], running: ReadonlySet<string>, redos: Map<string, number>): void {
  const cps = checkpointsOf(run);
  for (const n of nodes) {
    if (!run.done.includes(n.id) || running.has(n.id) || !REDO_WHEN[n.id]) continue;
    const was = cps[n.id]?.inputKey;
    if (!was || was === inputKeyOf(run, n.id) || (redos.get(n.id) ?? 0) >= MAX_REDOS) continue;
    redos.set(n.id, (redos.get(n.id) ?? 0) + 1);
    run.done = run.done.filter((s) => s !== n.id);
    run.note(`${n.id}: what it checked changed since; doing it again`);
  }
}

/**
 * S41.3: runs the steps that aren't done as a graph: each starts once the steps it needs are done, up to MAX_PARALLEL
 * at once, in pipeline order. After a failure (or a pause) nothing new starts; the steps already running finish.
 */
export function runPipeline(steps: readonly string[], id: string, deps: PipelineDeps): Promise<Run> {
  return withLock(lockPath(deps.store), async () => {
    const run = deps.store.runState(id);
    const last = run.done.at(-1);
    console.log(`Run ${id}${last ? ` (resuming after ${last})` : ""}`);
    const nodes = nodesOf(steps);
    const pipe = deps.pipe ?? steps;
    const running = new Map<string, Promise<boolean>>();
    const redos = new Map<string, number>();
    let stopped = false;
    try {
      // A process that stopped mid-step left steps "running": nothing runs yet in this one.
      run.running = [];
      run.current = null;
      run.runningSince = {};
      run.pipeline = [...steps]; // S41.6: the steps of this run, for the time-left estimate
      for (;;) {
        redoStale(run, nodes, new Set(running.keys()), redos);
        if (!stopped)
          for (const step of readyNodes(nodes, run.done, [...running.keys()], deps.maxParallel ?? MAX_PARALLEL))
            running.set(step, execute(run, step, deps, pipe, nodes));
        if (!running.size) break;
        const [step, ok] = await Promise.race([...running].map(([s, p]) => p.then((r) => [s, r] as const)));
        running.delete(step);
        if (!ok) stopped = true;
      }
    } finally {
      writers.delete(run.date);
      await settleEarly(run); // S41.2: early work no step used still has its cost recorded
      run.save();
    }
    if (stopped || !nodes.every((n) => run.done.includes(n.id))) return run;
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
    await execute(run, step, { ...deps, early: undefined }, deps.pipe ?? [step]); // S41.2: one step starts nothing early
    writers.delete(run.date);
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
