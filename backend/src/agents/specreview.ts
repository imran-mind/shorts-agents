// E38 (issue #89): the creator reviews the specs (edit, remove, reorder, add their own) and picks the 4–8 the video
// features. Required for this template: no showcase is written or rendered from specs nobody reviewed, scheduled or
// not. The run waits here (Paused) until POST /api/specs/review.
import { gadgetOf, featuredProblem } from "../lib/gadget.ts";
import { Paused } from "../pipeline.ts";
import type { Run } from "../lib/store.ts";

export async function run(state: Run): Promise<void> {
  const g = gadgetOf(state);
  if (!g) {
    state.note("specreview: not a gadget showcase");
    return;
  }
  if (g.review?.status === "approved" && !featuredProblem(g.featured)) {
    state.note(`specreview: ${g.featured!.length} specs approved by you`);
    return;
  }
  state.gadget = { ...g, review: { status: "waiting", at: new Date().toISOString() } };
  throw new Paused("your spec review: open the video in Video drafts → Your videos, check the specs and pick 4 to 8 to feature");
}
