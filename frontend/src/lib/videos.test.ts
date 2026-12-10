import assert from "node:assert/strict";
import { test } from "node:test";
import type { VideoRow } from "@contract";
import { filterRows, isFilter, startedText } from "./videos.ts";

const row = (state: VideoRow["state"], runId: string): VideoRow => ({ runId, episode: null, title: runId, layout: "reel", startedAt: "2026-12-10T03:30:00Z", state, stage: null, step: null, progress: 0, draft: null, costUsd: 0 });

test("Your videos: the tabs; In progress includes the waiting one (E25)", () => {
  const rows = [row("queued", ""), row("making", "a"), row("completed", "b"), row("failed", "c")];
  assert.equal(filterRows(rows, "all").length, 4);
  assert.deepEqual(filterRows(rows, "making").map((r) => r.state), ["queued", "making"]);
  assert.deepEqual(filterRows(rows, "failed").map((r) => r.runId), ["c"]);
  assert.deepEqual([isFilter("making"), isFilter("nope"), isFilter(null)], [true, false, false]);
});

test("startedText: the time with AM/PM today, the date too on another day", () => {
  const now = new Date(2026, 11, 10, 15, 0);
  assert.match(startedText(new Date(2026, 11, 10, 9, 5).toISOString(), now), /^Started 9:05\sAM$/);
  assert.match(startedText(new Date(2026, 11, 3, 21, 5).toISOString(), now), /^Started 3 Dec, 9:05\sPM$/);
});
