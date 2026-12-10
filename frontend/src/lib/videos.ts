// E25 (issue #21): "Your videos" on Video drafts: the filter tabs and a card's start time. Pure.
import type { VideoRow } from "@contract";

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
