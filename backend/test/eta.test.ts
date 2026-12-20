// S41.6 (E41, issue #94): the time-left estimate on Video generation.
import assert from "node:assert/strict";
import { test } from "node:test";
import { timeLeftMs } from "../src/lib/eta.ts";
import { timeLeftOf } from "../src/api/state.ts";
import type { Store } from "../src/lib/store.ts";

const min = 60000;
const base = { steps: ["research", "script", "video", "framecheck", "cover"], medians: { research: 2 * min, script: 1 * min, video: 3 * min, framecheck: 1 * min, cover: 0.5 * min }, now: 1_000_000 };

test("timeLeftMs: a fresh run is the longest chain of medians (steps run one after another here)", () => {
  assert.equal(timeLeftMs({ ...base, done: [], runningSince: {} }), 7.5 * min);
});

test("timeLeftMs: done steps count nothing; a running step counts what it has left", () => {
  const left = timeLeftMs({ ...base, done: ["research"], runningSince: { script: base.now - 0.5 * min }, now: base.now });
  // script has 0.5 min left, then video 3, framecheck 1, cover 0.5
  assert.equal(left, 5 * min);
});

test("timeLeftMs: a running step over its median counts 0, never negative", () => {
  const left = timeLeftMs({ ...base, done: ["research"], runningSince: { script: base.now - 5 * min }, now: base.now });
  assert.equal(left, 4.5 * min);
});

test("timeLeftMs: parallel steps take the longer chain, not the sum", () => {
  // style needs nothing and video needs only style (NEEDS), so research (2 min) runs beside them: the chain is video (3).
  const steps = ["research", "style", "video"];
  const medians = { research: 2 * min, style: 0, video: 3 * min };
  assert.equal(timeLeftMs({ steps, done: [], runningSince: {}, medians, now: 0 }), 3 * min);
});

test("timeLeftMs: nothing left when everything is done; missing medians count 0", () => {
  assert.equal(timeLeftMs({ ...base, done: base.steps, runningSince: {} }), 0);
  assert.equal(timeLeftMs({ steps: ["a", "b"], done: [], runningSince: {}, medians: {}, now: 0 }), 0);
});

test("timeLeftOf: each user's estimate comes from their own runs, also when the run ids are the same", () => {
  const user = (dataDir: string, ms: number) =>
    ({ dataDir, allRuns: () => ["2026-12-20"], runState: () => ({ date: "2026-12-20", done: ["script"], timing: { script: { ms } }, log: [] }) }) as unknown as Store;
  const going = { running: ["script"], done: [], pipeline: ["script"], runningSince: { script: 0 } };
  assert.equal(timeLeftOf(user("data/users/a", 2 * min), going, new Date(0))?.minutes, 2);
  assert.equal(timeLeftOf(user("data/users/b", 9 * min), going, new Date(0))?.minutes, 9);
});
