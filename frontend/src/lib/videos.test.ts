import assert from "node:assert/strict";
import { test } from "node:test";
import type { VideoRow } from "@contract";
import { filterRows, isFilter, retriesNote, retryQuestion, startedText } from "./videos.ts";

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

test("retryQuestion (E33): what is reused, what runs again and the estimate; start over says it's the same video", () => {
  const p = { mode: "resume" as const, from: "video", fromLabel: "Video", reused: ["Research", "Script"], rerun: ["Video", "Render", "Cover"], missing: [], legacy: false, retries: 0, maxRetries: 5, estimateUsd: 0.3, estimateMs: 240_000 };
  const text = retryQuestion(p, "DNS");
  assert.match(text, /^Retry "DNS" from Video\?/);
  assert.match(text, /Reused ✓ \(no new cost\): Research, Script\./);
  assert.match(text, /Runs again: Video, Render, Cover \(about \$0\.30 and 4 min\)/);
  assert.match(retryQuestion({ ...p, missing: ["Script"], legacy: true }, "DNS"), /Script will be redone[\s\S]*before checkpoints/);
  assert.match(retryQuestion({ ...p, mode: "restart" }, "DNS"), /Start "DNS" over[\s\S]*no new video from your daily limit/);
  assert.deepEqual([retriesNote(0), retriesNote(1), retriesNote(2)], ["", " (includes 1 retry)", " (includes 2 retries)"]);
});
