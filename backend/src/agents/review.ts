// E28 (issue #26): the creator reviews the script before the video is made (the creator in the loop). A video made
// from Create waits here (Paused) until the creator approves it, edited or not, on the dashboard
// (POST /api/review → `run --run <id>`). Scheduled videos (autorun) and videos made with review turned off go on.
import { Paused } from "../pipeline.ts";
import type { Run } from "../lib/store.ts";

export interface Review {
  status: "waiting" | "approved";
  at: string;
  /** Approved: the share of lines the creator changed (0–100). */
  editedPct?: number;
}

export const reviewOf = (run: object): Review | undefined => {
  const r = (run as { review?: unknown }).review as Partial<Review> | undefined;
  return r && (r.status === "waiting" || r.status === "approved") ? (r as Review) : undefined;
};

export async function run(state: Run): Promise<void> {
  const r = reviewOf(state);
  if (r?.status === "approved") {
    state.note(`review: approved by you${r.editedPct ? ` (${r.editedPct}% changed)` : ""}`);
    return;
  }
  if (state.reviewScript !== true) {
    state.note("review: skipped (scheduled video, or review is off in Video settings)");
    return;
  }
  state.review = { status: "waiting", at: new Date().toISOString() } satisfies Review;
  throw new Paused("your script review: open the video in Video drafts → Your videos, then approve or edit its script");
}
