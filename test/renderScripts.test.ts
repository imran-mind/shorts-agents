import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error: plain .mjs script without types
import { episode, isTempError, retryOnTempError } from "../video/scripts/remotion.mjs";
import { grid, sheetFrames, sheetSize } from "../video/src/sheetLayout.ts";

test("contact sheet: n evenly spaced frames, a near-square grid", () => {
  assert.deepEqual(sheetFrames(100, 4), [12, 37, 62, 87]);
  assert.deepEqual(sheetFrames(3, 36), [0, 1, 2]);
  assert.deepEqual(grid(36), { cols: 6, rows: 6 });
  assert.deepEqual(grid(10), { cols: 4, rows: 3 });
  assert.equal(sheetSize(36).width, 6 * (270 + 6) + 6);
});

test("temp-folder errors get one retry; other errors don't", async () => {
  assert.equal(isTempError(new Error("EBUSY: resource busy or locked, rmdir 'C:\Temp\remotion-x'")), true);
  assert.equal(isTempError({ output: "ENOENT: no such file, open 'C:\Users\a\AppData\Local\Temp\react-motion-render'" }), true);
  assert.equal(isTempError(new Error("Composition e01 not found")), false);

  let calls = 0;
  const flaky = async () => {
    calls++;
    if (calls === 1) throw new Error("EPERM: operation not permitted");
    return "ok";
  };
  assert.equal(await retryOnTempError(flaky, () => {}), "ok");
  assert.equal(calls, 2);
  await assert.rejects(retryOnTempError(async () => { throw new Error("bad props"); }, () => {}), /bad props/);
});

test("scripts reject a bad episode id with a usage line", () => {
  assert.throws(() => episode("x1"), /Usage: node scripts/);
  assert.throws(() => episode(undefined), /Usage/);
});

test("cover frame: the middle of the chosen line, inside the video", async () => {
  // @ts-expect-error: plain .mjs script without types
  const { coverFrame } = await import("../video/scripts/cover.mjs");
  const timing = { lines: [{ s: 0, e: 2 }, { s: 3, e: 5 }] };
  assert.equal(coverFrame(timing, 1, 1000), 120);
  assert.equal(coverFrame(timing, 1, 100), 99);
  assert.throws(() => coverFrame(timing, 4, 100), /Line 4 doesn't exist/);
});
