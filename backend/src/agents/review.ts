// E28 (issue #26) had the creator review the script before the video was made. Issue #92 removed that stop: the
// pipeline no longer runs this step (cli.ts PLAN), and the creator approves the finished video instead. A run that
// was already waiting for its script review can still be approved on the dashboard (POST /api/review); if one
// reaches this step anyway, it goes on as approved, so no video is ever stuck here.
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
  if (r?.status === "waiting") {
    state.review = { status: "approved", at: new Date().toISOString(), editedPct: 0 } satisfies Review;
    state.note("review: the script review is gone (#92): you approve the finished video instead");
    return;
  }
  state.note("review: skipped (you approve the finished video)");
}
