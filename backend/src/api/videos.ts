// E25 (issue #21): every video a user started, each with its own progress, for Video drafts' "Your videos" list.
// One run file = one video, so each video's workflow is its own run file (never one global "current job"): this
// reads them and says, per video, where it is. Pure; read-only.
import type { RunData } from "../lib/schemas.ts";
import { isLayoutId, type LayoutId } from "../lib/layouts.ts";
import { byRun, statusOf, type DraftStatus } from "./drafts.ts";
import { snapshotOf } from "../lib/templates.ts";
import { startOf } from "../lib/quota.ts";
import { checkpointsOf, classify, MAX_RETRIES, retriesOf } from "../lib/checkpoint.ts";

/** E33 (issue #45): each making step as a short name, for "Retry from Video" and the reuse preview. */
export const STEP_LABEL: Record<string, string> = {
  transcribe: "Transcription", research: "Web research", hooks: "Hooks", strategy: "Topic", script: "Script", factcheck: "Fact check",
  safety: "Safety check", review: "Script review", style: "Style", video: "Video", framecheck: "Render", cover: "Cover",
};

/** The steps that make this run's video, in order. */
export const makingOf = (run: object): readonly string[] =>
  (run as { recording?: unknown }).recording ? RECORD_MAKING : (run as { gadget?: unknown }).gadget ? GADGET_MAKING : MAKING;

/** The steps that make a video, in order (publish and approval come after: a made video is "completed"). */
export const MAKING = ["research", "hooks", "strategy", "script", "factcheck", "safety", "style", "video", "framecheck", "cover"] as const; // #92: no review
/** E32 (issue #16): a Recording Studio video's making steps (the creator's own words: no writing steps). */
export const RECORD_MAKING = ["transcribe", "video", "framecheck", "cover"] as const;
/** E38 (issue #89): a 3D Gadget Showcase: the specs are looked up and reviewed by the creator first. */
export const GADGET_MAKING = ["specs", "specreview", ...MAKING] as const;

/** What each step is doing, for the card ("Writing the script…"). */
export const STAGE_TEXT: Record<string, string> = {
  transcribe: "Transcribing your recording",
  research: "Researching",
  specs: "Looking up the specs",
  specreview: "Waiting for your spec review",
  hooks: "Collecting hooks",
  strategy: "Picking the topic",
  script: "Writing the script",
  factcheck: "Fact-checking",
  safety: "Checking monetization safety",
  review: "Waiting for your script review",
  style: "Picking a style",
  video: "Building the video",
  framecheck: "Checking frames and rendering",
  cover: "Making the cover and caption",
  approval: "Waiting for you",
  publish: "Posting",
};

export type VideoState = "queued" | "making" | "review" | "completed" | "failed";

export interface VideoRow {
  runId: string;
  episode: string | null;
  title: string;
  layout: LayoutId;
  /** ISO time it was started. */
  startedAt: string;
  state: VideoState;
  /** What it's doing now (making), or the step it stopped at (failed); null when completed or queued. */
  stage: string | null;
  /** The step id behind `stage`. */
  step: string | null;
  /** 0–100: the making steps done. */
  progress: number;
  /** Completed: where the draft is now (waiting for you, approved …). */
  draft: DraftStatus | null;
  costUsd: number;
  /** Queued: the place in the line. */
  place?: number;
  error?: string;
  /** E23: the template's name; null before templates. */
  template?: string | null;
  /** E28: the Monetization Safety verdict, once checked. */
  safety?: "safe" | "review" | "high" | null;
  /** E32: "recording" for a Recording Studio video (the creator's own voice). */
  source?: "recording";
  /** E33: how many times it was retried (its cost includes every attempt). */
  retries?: number;
  /** E33: a failed video: why in plain words, whether trying again may help, and the steps it may be redone from. */
  retry?: { reason: string; kind: "retryable" | "permanent"; retries: number; maxRetries: number; redo: string[] };
  /** E34: downloaded at least once (the manual-upload pack). */
  downloaded?: boolean;
}

/** Where one run is. `making`: a job of this user is making this run now. */
export function videoRow(run: RunData, making: boolean): VideoRow {
  const mp4 = (run.render as { mp4?: string } | undefined)?.mp4;
  const done = new Set(run.done);
  const rec = run.recording as { name?: string } | undefined;
  const steps = makingOf(run);
  const made = steps.filter((s) => done.has(s)).length;
  const meta = run.meta as { title?: string } | undefined;
  const topic = (run.topic as { topic?: string } | undefined)?.topic;
  const requested = typeof run.requestedTopic === "string" ? run.requestedTopic : undefined;
  const episode = typeof run.episode === "string" ? run.episode : null;
  const base = {
    runId: run.date,
    episode,
    title: meta?.title || rec?.name || topic || requested || "A topic the AI picks",
    layout: isLayoutId(run.layout) ? run.layout : ("reel" as const),
    startedAt: startOf(run).toISOString(),
    costUsd: Math.round(run.costUsd * 100) / 100,
    template: snapshotOf(run)?.name ?? null,
    safety: (run.safety as { verdict?: "safe" | "review" | "high" } | undefined)?.verdict ?? null,
    ...(rec ? { source: "recording" as const } : {}),
    ...(retriesOf(run) ? { retries: retriesOf(run) } : {}),
    ...((run.downloads as { first?: string } | undefined)?.first ? { downloaded: true } : {}),
  };
  if (mp4 && episode) return { ...base, state: "completed", stage: null, step: null, progress: 100, draft: statusOf(run) };
  const next = steps.find((s) => !done.has(s)) ?? null;
  const progress = Math.round((made / steps.length) * 100);
  if (making) {
    // S41.3: several steps can run at once ("Fact-checking… · Checking monetization safety…").
    const now = Array.isArray(run.running) && run.running.length ? (run.running as string[]) : run.current ? [run.current] : [];
    const step = now[0] ?? next;
    const stage = now.length ? now.map((s) => `${STAGE_TEXT[s] ?? s}…`).join(" · ") : step ? `${STAGE_TEXT[step] ?? step}…` : "Starting…";
    return { ...base, state: "making", step, stage, progress, draft: null };
  }
  // E28: stopped for the creator's script review (not a failure).
  if (!run.failed && (run.review as { status?: string } | undefined)?.status === "waiting")
    return { ...base, state: "review", step: "review", stage: "Waiting for your script review", progress, draft: null };
  // Not being made and no video: it failed (or stopped) at its first unfinished step.
  const step = run.failed ?? next;
  const last = run.log.findLast((l) => / FAILED: /.test(l));
  return {
    ...base,
    state: "failed",
    step,
    stage: step ? `Failed at ${STAGE_TEXT[step]?.toLowerCase() ?? step}` : "Stopped",
    progress,
    draft: null,
    ...(last ? { error: last.replace(/^\S+ /, "").slice(0, 300) } : {}),
    retry: retryInfo(run, step, last),
  };
}

/** E33: a failed run's reason, kind and the done steps it may be redone from. */
function retryInfo(run: RunData, step: string | null, lastLog: string | undefined): NonNullable<VideoRow["retry"]> {
  const cp = step ? checkpointsOf(run)[step] : undefined;
  const why = cp?.error ?? (lastLog ? classify(lastLog) : { kind: "retryable" as const, reason: "it stopped before it finished" });
  const label = step ? (STEP_LABEL[step] ?? step) : "It";
  return {
    reason: `${label} failed: ${why.reason}`,
    kind: why.kind,
    retries: retriesOf(run),
    maxRetries: MAX_RETRIES,
    redo: makingOf(run).filter((s) => run.done.includes(s)),
  };
}

/** Every video started in the last `days` days, newest first, plus a waiting one (queued) at the top. */
export function videoList(runs: RunData[], o: { active: boolean; now: Date; days?: number; queued?: { place: number; topic?: string; since: string } | null }): VideoRow[] {
  const from = new Date(o.now.getTime() - (o.days ?? 30) * 86_400_000).toISOString().slice(0, 10);
  const sorted = runs.filter((r) => r.date.slice(0, 10) >= from).sort((a, b) => byRun(b.date, a.date));
  // While this user's pipeline runs, the run it's on is the one with a step in progress, else the newest (between steps).
  const on = o.active ? (sorted.find((r) => r.current) ?? sorted[0])?.date : undefined;
  const rows = sorted
    .filter((r) => r.done.length || r.current || r.failed || r.date === on || (r.render as { mp4?: string } | undefined)?.mp4)
    .map((r) => videoRow(r, r.date === on && !(r.render as { mp4?: string } | undefined)?.mp4));
  if (o.queued)
    rows.unshift({
      runId: "",
      episode: null,
      title: o.queued.topic ?? "A topic the AI picks",
      layout: "reel",
      startedAt: o.queued.since,
      state: "queued",
      stage: `Queued (#${o.queued.place})`,
      step: null,
      progress: 0,
      draft: null,
      costUsd: 0,
      place: o.queued.place,
    });
  return rows;
}

/** The counts for the filter tabs. */
export function videoCounts(rows: readonly VideoRow[]): Record<"all" | "making" | "completed" | "failed", number> {
  return {
    all: rows.length,
    making: rows.filter((r) => r.state === "making" || r.state === "queued" || r.state === "review").length,
    completed: rows.filter((r) => r.state === "completed").length,
    failed: rows.filter((r) => r.state === "failed").length,
  };
}
