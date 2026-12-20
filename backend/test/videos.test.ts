// E25 (issue #21): one workflow per video: each run file is its own video with its own progress.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { RunData } from "../src/lib/schemas.ts";
import { MAKING, videoCounts, videoList, videoRow } from "../src/api/videos.ts";
import { parseRunArgs } from "../src/lib/args.ts";

const run = (date: string, extra: Partial<RunData> & Record<string, unknown> = {}): RunData => ({ date, done: [], current: null, failed: null, log: [], costUsd: 0, costs: [], ...extra }) as RunData;
const now = new Date("2026-12-10T10:00:00Z");

test("videoRow: making shows its step and progress; failed says where; completed has its draft status", () => {
  const making = videoRow(run("2026-12-10-2", { done: ["research", "hooks", "strategy"], current: "script", requestedTopic: "DNS", layout: "desktop" }), true);
  assert.deepEqual([making.state, making.stage, making.step, making.progress, making.title, making.layout], ["making", "Writing the script…", "script", Math.round((3 / MAKING.length) * 100), "DNS", "desktop"]);
  const failed = videoRow(run("2026-12-10", { done: ["research"], failed: "hooks", log: ["10:00:01 hooks FAILED: Claude said no"] }), false);
  assert.deepEqual([failed.state, failed.stage, failed.error], ["failed", "Failed at collecting hooks", "hooks FAILED: Claude said no"]);
  const done = videoRow(run("2026-12-09", { done: [...MAKING], episode: "e04", render: { mp4: "x.mp4" }, meta: { title: "Your cache is lying" }, approval: { status: "asked" } }), false);
  assert.deepEqual([done.state, done.progress, done.draft, done.title], ["completed", 100, "waiting", "Your cache is lying"]);
  // A run whose process died mid-step (current left set) and no job: it stopped.
  assert.equal(videoRow(run("2026-12-10", { done: ["research"], current: "hooks" }), false).state, "failed");
});

test("videoRow (S41.3): two steps running at once both show", () => {
  const r = videoRow(run("2026-12-10-2", { done: ["research", "hooks", "strategy", "script", "style"], current: "factcheck", running: ["factcheck", "safety"] }), true);
  assert.deepEqual([r.step, r.stage], ["factcheck", "Fact-checking… · Checking monetization safety…"]);
});

test("videoList: every video on its own, newest first; only the run being made is 'making'; the waiting one on top", () => {
  const runs = [
    run("2026-12-10", { done: [...MAKING], episode: "e05", render: { mp4: "a.mp4" } }),
    run("2026-12-10-2", { done: ["research"], failed: "hooks" }),
    run("2026-12-10-3", { done: ["research", "hooks"], current: "strategy" }),
    run("2026-11-01", { done: [...MAKING], episode: "e01", render: { mp4: "old.mp4" } }), // older than 30 days
    run("2026-12-09"), // an empty run file: not a video
  ];
  const rows = videoList(runs, { active: true, now, queued: { place: 2, topic: "Vector DBs", since: now.toISOString() } });
  assert.deepEqual(rows.map((r) => [r.runId, r.state]), [["", "queued"], ["2026-12-10-3", "making"], ["2026-12-10-2", "failed"], ["2026-12-10", "completed"]]);
  assert.equal(rows[0]!.stage, "Queued (#2)");
  assert.deepEqual(videoCounts(rows), { all: 4, making: 2, completed: 1, failed: 1 });
  // No job running: nothing is "making", whatever a run file says.
  assert.equal(videoList(runs, { active: false, now }).filter((r) => r.state === "making").length, 0);
});

test("run --run <id> goes on with that video's own run (Retry)", () => {
  assert.deepEqual(parseRunArgs(["--run", "2026-12-10-2"]), { fresh: false, run: "2026-12-10-2" });
  assert.throws(() => parseRunArgs(["--run", "../x"]), /--run <run id>/);
});
