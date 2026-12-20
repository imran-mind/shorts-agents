import assert from "node:assert/strict";
import { test } from "node:test";
import { camera, FADE_FRAMES, shots } from "../video/src/kenburns.ts";
import type { FacelessPlan, Timing } from "../video/src/types.ts";

test("camera: zoom in, zoom out, pan right, pan left, repeated; a pan never uncovers an edge", () => {
  const near = (i: number, p: number) => Object.values(camera(i, p)).map((v) => +v.toFixed(3));
  assert.deepEqual([near(0, 0), near(0, 1)], [[1, 0], [1.14, 0]]);
  assert.deepEqual([near(1, 0), near(1, 1)], [[1.14, 0], [1, 0]]);
  assert.deepEqual([near(2, 0), near(2, 1)], [[1.12, -3], [1.12, 3]]);
  assert.deepEqual([near(7, 0), near(7, 1)], [[1.12, 3], [1.12, -3]]);
  for (let i = 0; i < 12; i++) for (const p of [0, 0.3, 1]) assert.ok(Math.abs(camera(i, p).x) <= ((camera(i, p).scale - 1) / 2) * 100 + 1e-9);
});

test("shots: from frame 0 to the end with no gap, each overlapping the next by the fade; shared lines count once", () => {
  const scene = (from: number, to: number) => ({ from, to, prompt: "p", image: "images/e05-01.png" });
  const plan: FacelessPlan = { template: "ai_faceless_story", mood: "calm", visualStyle: "anime", visualAnchor: "w", scenes: [scene(0, 0), scene(1, 2), scene(3, 3)] };
  const timing: Timing = { words: [], lines: [{ s: 0.2, e: 3 }, { s: 3.1, e: 5 }, { s: 5.2, e: 8 }, { s: 8, e: 10 }], duration: 10 };
  assert.deepEqual(shots(plan, timing), [{ from: 0, to: 93 + FADE_FRAMES }, { from: 93, to: 240 + FADE_FRAMES }, { from: 240, to: 308 }]);
});
