// E50 S50.1 (#187): where the video of an approved story is. The run is found by its words: it was started with exactly
// the story's lines. Pure: the caller passes what the server knows (the line, the job, the clock).
import type { RunData } from "./schemas.ts";
import { videoRow } from "../api/videos.ts";
import { cleanScriptText } from "./ownscript.ts";
import type { IdeaSet, VideoNow } from "../api/types.ts";

export const storyText = (set: IdeaSet) => cleanScriptText((set.story?.lines ?? []).map((l) => l.text).join("\n"));

export function runOfStory(set: IdeaSet, runs: RunData[]): RunData | null {
  const text = storyText(set);
  return runs.findLast((r) => (r.ownScript as { text?: string } | undefined)?.text === text && String(r.startedAt ?? "") >= (set.videoAsked ?? "")) ?? null;
}

/** S25.4: is this job (its CLI arguments) the one making this story's video? A new one carries the words; a retry the run. */
export function isStoryJob(args: string[], set: IdeaSet, run: RunData | null): boolean {
  const own = args.indexOf("--own-script");
  if (own >= 0) return (JSON.parse(args[own + 1]!) as { text?: string }).text === storyText(set);
  const again = args.indexOf("--run");
  return again >= 0 && args[again + 1] === run?.date;
}

/** #191: the part that failed, in everyday words. */
const PARTS: Record<string, string> = { video: "making the voice and pictures", framecheck: "putting the video together", cover: "making the cover" };

/** Starting takes a moment: until then a missing run is not a stopped one. */
const STARTING_MS = 2 * 60_000;

export function videoNow(o: { set: IdeaSet; run: RunData | null; running: boolean; place: number; now: Date }): VideoNow {
  const { run, running, place } = o;
  if (place > 0) return { state: "queued", progress: 0, stage: null, place };
  if (run) {
    const row = videoRow(run, running);
    if (row.state === "completed") return { state: "ready", progress: 100, stage: null, mp4: (run.render as { mp4: string }).mp4 };
    if (row.state === "making") return { state: "making", progress: row.progress, stage: row.stage };
    return { state: "stopped", progress: 0, stage: null, ...(row.step ? { part: PARTS[row.step] ?? "getting the story ready" } : {}) };
  } else if (running || o.now.getTime() - Date.parse(o.set.videoAsked ?? "") < STARTING_MS) return { state: "making", progress: 0, stage: null };
  return { state: "stopped", progress: 0, stage: null };
}
