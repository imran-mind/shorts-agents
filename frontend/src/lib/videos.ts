// E25 (issue #21): "Your videos" on Video drafts: the filter tabs and a card's start time. Pure.
import type { RetryPreview, VideoRow } from "@contract";

export type VideoFilter = "all" | "making" | "completed" | "failed";

export const FILTERS: { id: VideoFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "making", label: "In progress" },
  { id: "completed", label: "Completed" },
  { id: "failed", label: "Failed" },
];

export const isFilter = (v: string | null): v is VideoFilter => FILTERS.some((f) => f.id === v);

/** The rows a tab shows (In progress includes the queued one and any waiting for a script review). */
export function filterRows(rows: readonly VideoRow[], f: VideoFilter): VideoRow[] {
  if (f === "all") return [...rows];
  if (f === "making") return rows.filter((r) => r.state === "making" || r.state === "queued" || r.state === "review"); // E28: review waits for you
  return rows.filter((r) => r.state === f);
}

/** "Started 9:05 AM" today, "Started 3 Dec, 9:05 PM" another day. */
export function startedText(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay ? `Started ${time}` : `Started ${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${time}`;
}

/** E33 (issue #45): the question before a retry: what is reused, what runs again, and the estimate. Pure. */
export function retryQuestion(p: RetryPreview, title: string): string {
  const mins = Math.max(1, Math.round(p.estimateMs / 60_000));
  const cost = `about $${p.estimateUsd.toFixed(2)} and ${mins} min`;
  if (p.mode === "restart")
    return `Start "${title}" over from the beginning? Every step runs again (${p.rerun.join(", ")}), so the script and voice will be new: ${cost} more. It stays the same video (no new video from your daily limit).`;
  const lines = [p.mode === "from" ? `Redo "${title}" from ${p.fromLabel}?` : `Retry "${title}" from ${p.fromLabel}?`];
  if (p.reused.length) lines.push(`Reused ✓ (no new cost): ${p.reused.join(", ")}.`);
  lines.push(`Runs again: ${p.rerun.join(", ")} (${cost}).`);
  if (p.missing.length) lines.push(`${p.missing.join(", ")} will be redone: its saved files were missing.`);
  if (p.legacy && p.mode === "resume") lines.push("This video was made before checkpoints: its finished steps are reused as they are.");
  return lines.join("\n");
}

/** "includes 1 retry" for a video's cost; "" with none. */
export const retriesNote = (n: number | undefined) => (n ? ` (includes ${n} ${n === 1 ? "retry" : "retries"})` : "");
