// Video drafts: every finished video (a run with a rendered MP4), by the day its run started, with its cost,
// how long it took to make, and where it is now (waiting for me, approved, private on YouTube …). Pure; read-only.
import type { RunData } from "../lib/schemas.ts";
import { approvalOf } from "../agents/approval.ts";
import { isLayoutId, type LayoutId } from "../lib/layouts.ts";

export type DraftStatus = "ready" | "waiting" | "edit-asked" | "editing" | "retrying" | "switching" | "approved" | "rejected" | "private" | "scheduled" | "on-youtube";

export interface DraftItem {
  episode: string;
  runId: string;
  /** The day the run started (YYYY-MM-DD). */
  date: string;
  title: string;
  cover: string | null;
  mp4: string;
  seconds: number | null;
  /** Everything the run spent on Claude, in USD. */
  costUsd: number;
  /** Time to make the video, in ms; null when unknown. */
  makeMs: number | null;
  /** True when makeMs comes from the run log's times instead of measured step times. */
  estimated: boolean;
  version: number;
  status: DraftStatus;
  youtubeId: string | null;
  /** When a scheduled upload goes public. */
  postAt: string | null;
  /** E15: when the files were deleted (one day after rejected or on YouTube); null while kept. */
  deleted: string | null;
  /** E22: the layout it was made in; videos from before layouts were all reels. */
  layout: LayoutId;
}

export interface StepTiming {
  started: string;
  ms: number;
}

/** Steps after the video is made; their time isn't "making" it. */
const AFTER = new Set(["publish"]);

const runOrder = (id: string): [string, number] => {
  const m = /^(\d{4}-\d{2}-\d{2})(?:-(\d+))?$/.exec(id);
  return [m?.[1] ?? id, Number(m?.[2] ?? 1)];
};
export const byRun = (a: string, b: string): number => {
  const [da, na] = runOrder(a);
  const [db, nb] = runOrder(b);
  return da === db ? na - nb : da < db ? -1 : 1;
};

const seconds = (hms: string): number => {
  const [h, m, s] = hms.split(":").map(Number);
  return (h ?? 0) * 3600 + (m ?? 0) * 60 + (s ?? 0);
};

/** Time to make: measured step times when they cover the making (through `cover`), else the run log from its first line to the cover.
 * (Runs made before step timing existed can still get a later step timed, e.g. approval; those use the log.) */
export function makeTime(run: Pick<RunData, "log"> & { timing?: unknown }): { ms: number | null; estimated: boolean } {
  const timing = run.timing as Record<string, StepTiming> | undefined;
  if (timing?.cover) {
    const ms = Object.entries(timing)
      .filter(([step]) => !AFTER.has(step))
      .reduce((sum, [, t]) => sum + (Number.isFinite(t.ms) ? t.ms : 0), 0);
    return { ms, estimated: false };
  }
  const times = run.log.map((l) => /^(\d{2}:\d{2}:\d{2}) (.*)$/.exec(l)).filter((m): m is RegExpExecArray => !!m);
  const first = times[0];
  const cover = times.findLast((m) => m[2]!.startsWith("cover:"));
  if (!first || !cover) return { ms: null, estimated: true };
  let s = seconds(cover[1]!) - seconds(first[1]!);
  if (s < 0) s += 86400; // past midnight
  return { ms: s * 1000, estimated: true };
}

export function statusOf(run: RunData): DraftStatus {
  const a = approvalOf(run);
  if (a?.status === "rejected") return "rejected";
  const publish = run.publish as { mode?: string; youtubeId?: string } | undefined;
  if (publish?.youtubeId && publish.mode !== "upload") return "on-youtube";
  if (publish?.mode === "upload") return "scheduled";
  if ((run.draft as { youtubeId?: string } | undefined)?.youtubeId) return "private";
  switch (a?.status) {
    case "approved":
      return "approved";
    case "asked":
      return "waiting";
    case "edit-asked":
      return "edit-asked";
    case "edit":
      return "editing";
    case "retry":
      return "retrying";
    case "relayout":
      return "switching";
    default:
      return "ready";
  }
}

/** One item per run that has an episode and a rendered MP4, oldest first. */
export function draftsOf(runs: RunData[]): DraftItem[] {
  const out: DraftItem[] = [];
  for (const run of [...runs].sort((a, b) => byRun(a.date, b.date))) {
    const episode = typeof run.episode === "string" ? run.episode : null;
    const mp4 = (run.render as { mp4?: string } | undefined)?.mp4;
    if (!episode || !mp4) continue;
    const meta = run.meta as { title?: string; cover?: string } | undefined;
    const topic = (run.topic as { topic?: string } | undefined)?.topic;
    const publish = run.publish as { mode?: string; youtubeId?: string; postAt?: string } | undefined;
    const status = statusOf(run);
    const { ms, estimated } = makeTime(run);
    // E15: with Cloud Storage the files play from the bucket (gs://…, streamed by /media); deleted one day after done.
    const blob = run.blob as { mp4?: string; cover?: string } | undefined;
    const expired = run.expired as { at?: string } | undefined;
    out.push({
      episode,
      runId: run.date,
      date: run.date.slice(0, 10),
      title: meta?.title || topic || episode,
      cover: expired ? null : blob ? (blob.cover ?? null) : (meta?.cover ?? null),
      mp4: blob?.mp4 ?? mp4,
      deleted: expired?.at ?? null,
      layout: isLayoutId(run.layout) ? run.layout : "reel",
      seconds: (run.video as { duration?: number } | undefined)?.duration ?? null,
      costUsd: Math.round(run.costUsd * 100) / 100,
      makeMs: ms,
      estimated,
      version: approvalOf(run)?.version ?? 1,
      status,
      youtubeId: publish?.youtubeId ?? (run.draft as { youtubeId?: string } | undefined)?.youtubeId ?? null,
      postAt: status === "scheduled" ? (publish?.postAt ?? null) : null,
    });
  }
  return out;
}

/** The drafts of one month (YYYY-MM), how many each day has, and the latest day with any. */
export function draftsMonth(items: DraftItem[], month: string): { month: string; items: DraftItem[]; days: Record<string, number>; latest: string | null } {
  const inMonth = items.filter((d) => d.date.startsWith(month + "-"));
  const days: Record<string, number> = {};
  for (const d of inMonth) days[d.date] = (days[d.date] ?? 0) + 1;
  return { month, items: inMonth, days, latest: items.at(-1)?.date ?? null };
}
