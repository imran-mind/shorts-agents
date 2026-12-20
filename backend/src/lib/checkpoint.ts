// E33 (issue #45): checkpoints. Each step that finishes leaves a record on its run (run.checkpoints[step]): status,
// attempts, times, cost, the error (with its kind), an input fingerprint and the files it made (path, size, sha256).
// The run file lives in the user's data folder (MongoDB keeps the video's document), so it survives restarts and
// redeploys. Retry reads them to decide where to go on: the first step not done, or the first done step whose files
// are missing or changed (and everything after it). Pure, except `fileRef`/`checkFiles`, which read files.
import { createHash } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

export type ErrorKind = "retryable" | "permanent";

export interface FileRef {
  path: string;
  size: number;
  sha256: string;
}

export interface StepCheckpoint {
  status: "ok" | "failed";
  attempts: number;
  startedAt: string;
  finishedAt: string;
  ms: number;
  /** What this step's attempts cost, in USD (every attempt adds up). */
  costUsd: number;
  /** A hash of what the step started from: the outputs of the steps before it. */
  fingerprint: string;
  /** A hash of the run's values this step wrote. */
  digest?: string;
  /** The run's top-level keys this step wrote. */
  keys?: string[];
  /** The files it made, checked again before a retry reuses them. */
  files?: FileRef[];
  error?: { message: string; kind: ErrorKind; reason: string };
  /** S41.3: a hash of what the step read, for a step made again when that changes (lib/nodes.ts REDO_WHEN). */
  inputKey?: string;
  /** Set when a later "Retry from here" or "Start over" replaced this checkpoint. */
  replacedAt?: string;
}

export type Checkpoints = Record<string, StepCheckpoint>;

/** At most this many retries (Retry, Retry from here, Start over) per video; then "contact support". */
export const MAX_RETRIES = 5;

/** Keys every run has that no step "writes" (bookkeeping), left out of a step's outputs. */
const BOOKKEEPING = new Set(["date", "done", "current", "running", "failed", "log", "costUsd", "costs", "timing", "subTimings", "checkpoints", "retries", "updatedAt", "pipeline", "runningSince"]);

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
/** A stable JSON (sorted keys) so the same value always hashes the same. */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

/** The run's step-written values, hashed key by key (for spotting what a step changed). */
export function valueHashes(run: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(run)) if (!BOOKKEEPING.has(k) && typeof v !== "function") out[k] = sha(stable(v));
  return out;
}

/** The keys whose value a step added or changed (before → after). */
export function changedKeys(before: Record<string, string>, after: Record<string, string>): string[] {
  return Object.keys(after).filter((k) => before[k] !== after[k]).sort();
}

/** The hash of a step's outputs: the current values of the keys it wrote. */
export function digestOf(run: Record<string, unknown>, keys: readonly string[]): string {
  return sha(stable(keys.map((k) => [k, run[k] ?? null])));
}

/** A step's input fingerprint: the digests of the done steps before it, in order. */
export function fingerprintOf(cps: Checkpoints, pipe: readonly string[], step: string, done: readonly string[]): string {
  const before = pipe.slice(0, Math.max(0, pipe.indexOf(step)));
  return sha(stable(before.filter((s) => done.includes(s)).map((s) => [s, cps[s]?.digest ?? null])));
}

/** Plain words for an error, and whether trying again may help (timeouts, limits, outages) or not (bad input, policy). */
export function classify(message: string): { kind: ErrorKind; reason: string } {
  const m = message.toLowerCase();
  if (/timed? ?out|etimedout|deadline/.test(m)) return { kind: "retryable", reason: "a service took too long to answer" };
  if (/\b429\b|rate.?limit|too many requests|quota/.test(m) && !/daily (video )?quota|videos? (a|per) day/.test(m)) return { kind: "retryable", reason: "a service's rate limit was hit" };
  if (/overloaded|\b5\d\d\b|unavailable|bad gateway|econnreset|econnrefused|enotfound|socket hang up|network|fetch failed/.test(m))
    return { kind: "retryable", reason: "a service was down or unreachable" };
  if (/another run is in progress/.test(m)) return { kind: "retryable", reason: "another video was being made" };
  if (/content policy|safety system|refus|blocked by|policy/.test(m)) return { kind: "permanent", reason: "the AI refused this content: change the topic or your angle" };
  if (/api key|add your|unauthori[sz]ed|\b401\b|\b403\b|invalid.*key|connect youtube/.test(m)) return { kind: "permanent", reason: "a key or connection is missing or wrong: fix it in Set up" };
  if (/fact check|factcheck/.test(m)) return { kind: "permanent", reason: "the script kept failing the fact check: try another topic or angle" };
  if (/no script|isn't transcribed|missing|not found|vanished/.test(m)) return { kind: "retryable", reason: "a file an earlier step made is missing" };
  return { kind: "permanent", reason: "the step stopped with an error" };
}

/** Resolves a path a step saved (absolute, or relative to the data folder). */
const abs = (p: string, dataDir: string) => (isAbsolute(p) ? p : resolve(dataDir, p));

/** The files a finished step made, from what it wrote on the run (absolute paths; data-folder-relative resolved). */
export function stepFiles(run: Record<string, unknown>, step: string, o: { dataDir: string; videoDir: string }): string[] {
  const ep = typeof run.episode === "string" ? run.episode : null;
  switch (step) {
    case "transcribe": {
      const v = (run.transcript as { voice?: string } | undefined)?.voice;
      return v ? [abs(v, o.dataDir)] : [];
    }
    case "video":
      return ep ? [join(o.videoDir, "public", "voice", `${ep}.wav`), join(o.videoDir, "src", "timing", `${ep}.json`), join(o.videoDir, "src", "plans", `${ep}.json`)] : [];
    case "framecheck": {
      const mp4 = (run.render as { mp4?: string } | undefined)?.mp4;
      return mp4 ? [abs(mp4, o.dataDir)] : [];
    }
    case "cover": {
      const c = (run.meta as { cover?: string } | undefined)?.cover;
      return c ? [abs(c, o.dataDir)] : [];
    }
    default:
      return [];
  }
}

/** Files whose content later steps may legitimately change (the plan: frame check fixes): checked for existence only. */
const EXISTS_ONLY = /[\\/]plans[\\/][^\\/]+\.json$/;

/** A file's size and sha256 (streamed: renders can be large). */
export function fileRef(path: string): Promise<FileRef> {
  return new Promise((done, fail) => {
    const h = createHash("sha256");
    createReadStream(path)
      .on("data", (c) => h.update(c))
      .on("error", fail)
      .on("end", () => done({ path, size: statSync(path).size, sha256: EXISTS_ONLY.test(path) ? "" : h.digest("hex") }));
  });
}

/** The files a step made, measured; a path that doesn't exist is left out. */
export async function measure(paths: readonly string[]): Promise<FileRef[]> {
  const out: FileRef[] = [];
  for (const p of paths) if (existsSync(p) && statSync(p).isFile()) out.push(await fileRef(p));
  return out;
}

/** Which of a checkpoint's files are missing or changed; [] when all are as saved. Stored copies (gs://) count as present. */
export async function badFiles(files: readonly FileRef[] | undefined, stored: (path: string) => boolean = () => false): Promise<string[]> {
  const bad: string[] = [];
  for (const f of files ?? []) {
    if (!existsSync(f.path)) {
      if (!stored(f.path)) bad.push(f.path);
      continue;
    }
    if (!f.sha256) continue;
    const now = await fileRef(f.path);
    if (now.size !== f.size || now.sha256 !== f.sha256) bad.push(f.path);
  }
  return bad;
}

export type RetryMode = "resume" | "restart" | "from";

export interface ResumePlan {
  /** The step the retry starts at (null: nothing left to do). */
  from: string | null;
  /** Done steps kept as they are ("Reused ✓"). */
  reused: string[];
  /** Steps that run again or for the first time. */
  rerun: string[];
  /** Done steps whose saved files were missing or changed (so they run again). */
  missing: string[];
  /** A run from before checkpoints: no files to check, so its done steps are trusted as they are. */
  legacy: boolean;
  retries: number;
  maxRetries: number;
  /** What the steps that run again cost last time, and how long they took (an estimate). */
  estimateUsd: number;
  estimateMs: number;
}

interface PlanRun {
  done: readonly string[];
  costs?: readonly { step: string; usd: number }[];
  timing?: unknown;
  checkpoints?: unknown;
  retries?: unknown;
}

/** Typical cost and time of a step when this run has no history for it. */
const TYPICAL: Record<string, { usd: number; ms: number }> = {
  research: { usd: 0.05, ms: 60_000 },
  hooks: { usd: 0.01, ms: 15_000 },
  strategy: { usd: 0.02, ms: 20_000 },
  script: { usd: 0.03, ms: 30_000 },
  factcheck: { usd: 0.05, ms: 45_000 },
  safety: { usd: 0.01, ms: 15_000 },
  style: { usd: 0.01, ms: 10_000 },
  transcribe: { usd: 0.02, ms: 40_000 },
  video: { usd: 0.05, ms: 90_000 },
  framecheck: { usd: 0.1, ms: 180_000 },
  cover: { usd: 0.01, ms: 30_000 },
};

export const checkpointsOf = (run: object): Checkpoints => {
  const c = (run as { checkpoints?: unknown }).checkpoints;
  return c && typeof c === "object" ? (c as Checkpoints) : {};
};
export const retriesOf = (run: object): number => {
  const r = (run as { retries?: unknown }).retries;
  return typeof r === "number" && r > 0 ? Math.floor(r) : 0;
};

/**
 * Where a retry starts and what it reuses. `making`: the steps that make the video (approval and publish come after).
 * resume: the first step not done, or the first done step with missing files; from: the given step; restart: the first.
 */
export function resumePlan(run: PlanRun, making: readonly string[], o: { mode: RetryMode; step?: string; missing?: readonly string[] }): ResumePlan {
  const cps = checkpointsOf(run);
  const done = new Set(run.done);
  const missing = (o.missing ?? []).filter((s) => making.includes(s));
  let at: number;
  if (o.mode === "restart") at = 0;
  else if (o.mode === "from") at = Math.max(0, making.indexOf(o.step ?? ""));
  else {
    const firstUndone = making.findIndex((s) => !done.has(s));
    const firstMissing = making.findIndex((s) => missing.includes(s));
    const c = [firstUndone, firstMissing].filter((i) => i >= 0);
    at = c.length ? Math.min(...c) : making.length;
  }
  const reused = making.slice(0, at).filter((s) => done.has(s));
  const rerun = making.slice(at);
  const timing = (run.timing ?? {}) as Record<string, { ms?: number }>;
  let estimateUsd = 0;
  let estimateMs = 0;
  for (const s of rerun) {
    const spent = (run.costs ?? []).filter((c) => c.step === s).reduce((a, c) => a + c.usd, 0);
    const tries = Math.max(1, cps[s]?.attempts ?? 1);
    estimateUsd += spent ? spent / tries : (TYPICAL[s]?.usd ?? 0);
    const ms = timing[s]?.ms;
    estimateMs += typeof ms === "number" && ms > 0 ? ms / tries : (TYPICAL[s]?.ms ?? 0);
  }
  return {
    from: rerun[0] ?? null,
    reused,
    rerun,
    missing,
    legacy: run.done.length > 0 && !Object.keys(cps).length,
    retries: retriesOf(run),
    maxRetries: MAX_RETRIES,
    estimateUsd: Math.round(estimateUsd * 100) / 100,
    estimateMs: Math.round(estimateMs / 1000) * 1000,
  };
}

/** Step outputs a "Start over" clears so every step makes them fresh (the video's choices stay: topic, template, writer…). */
const RESTART_CLEARS = ["review", "safety", "factcheck", "script", "topic", "hooks", "research", "style", "video", "render", "meta", "videoParts"];

/**
 * Puts a retry's plan on the run: the steps from `plan.from` on leave `done` (their checkpoints are marked replaced),
 * the failure is cleared and the retry counted. The run is then made with `run --run <id>`, which skips done steps.
 */
export function applyRetry(run: { done: string[]; failed: string | null; checkpoints?: unknown; retries?: unknown } & Record<string, unknown>, plan: ResumePlan, mode: RetryMode, at: string): void {
  const again = new Set(plan.rerun);
  run.done = run.done.filter((s) => !again.has(s));
  const cps = checkpointsOf(run);
  for (const s of plan.rerun) if (cps[s] && cps[s].status === "ok") cps[s] = { ...cps[s], replacedAt: at };
  run.checkpoints = cps;
  // A chosen redo ("Retry from here", "Start over") makes the voice and plan again; a plain retry reuses them.
  if (mode !== "resume" && again.has("video")) delete run.videoParts;
  if (mode === "restart") {
    // The episode id stays (never reused); a recording is transcribed again from its kept original.
    for (const k of RESTART_CLEARS) delete run[k];
    if (run.recording) delete run.transcript;
  }
  run.failed = null;
  run.retries = retriesOf(run) + 1;
}
