import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-expect-error: plain .mjs script without types
import { bundleKey, chunkRanges, chunksOf, concurrencyOf, episode, isTempError, retryOnTempError } from "../video/scripts/remotion.mjs";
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

test("S41.2: render concurrency is every CPU, or RENDER_CONCURRENCY (a number or a percentage), never above the CPUs", () => {
  assert.equal(concurrencyOf({}, 4), 4);
  assert.equal(concurrencyOf({ RENDER_CONCURRENCY: "2" }, 4), 2);
  assert.equal(concurrencyOf({ RENDER_CONCURRENCY: "50%" }, 8), 4);
  assert.equal(concurrencyOf({ RENDER_CONCURRENCY: "16" }, 4), 4);
  assert.equal(concurrencyOf({ RENDER_CONCURRENCY: "0" }, 4), 4);
  assert.equal(concurrencyOf({ RENDER_CONCURRENCY: "1%" }, 4), 1);
});

test("S41.2: the warm bundle's key changes with the episode's data and assets, and only then", (t) => {
  const root = mkdtempSync(join(tmpdir(), "bundle-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const video = join(root, "video");
  mkdirSync(join(video, "src", "plans"), { recursive: true });
  mkdirSync(join(video, "public", "voice"), { recursive: true });
  writeFileSync(join(video, "package.json"), "{}");
  writeFileSync(join(video, "src", "plans", "e01.json"), '{"scenes":[]}');
  writeFileSync(join(video, "public", "voice", "e01.wav"), "RIFF");
  const a = bundleKey(video);
  assert.equal(bundleKey(video), a);
  writeFileSync(join(video, "src", "plans", "e01.json"), '{"scenes":[1]}'); // a frame-check fix
  const b = bundleKey(video);
  assert.notEqual(b, a);
  writeFileSync(join(video, "public", "voice", "e01.wav"), "RIFF-new-voice");
  assert.notEqual(bundleKey(video), b);
});

test("S41.5: chunked render is off unless RENDER_CHUNKS asks, and never splits a short video", () => {
  assert.equal(chunksOf({}, 1800), 1);
  assert.equal(chunksOf({ RENDER_CHUNKS: "abc" }, 1800), 1);
  assert.equal(chunksOf({ RENDER_CHUNKS: "2" }, 1800), 2);
  assert.equal(chunksOf({ RENDER_CHUNKS: "4" }, 1800), 4);
  assert.equal(chunksOf({ RENDER_CHUNKS: "50" }, 9000), 8, "at most 8 parts");
  assert.equal(chunksOf({ RENDER_CHUNKS: "4" }, 100), 1, "under 4 s: one render");
  assert.equal(chunksOf({ RENDER_CHUNKS: "4" }, 150), 2, "one part per 2 s at most");
});

test("S41.5: chunk ranges cover every frame once, in order, as even as possible", () => {
  for (const [frames, n] of [[1509, 2], [1509, 4], [1800, 3], [7, 8]] as const) {
    const r = chunkRanges(frames, n);
    assert.equal(r[0][0], 0);
    assert.equal(r.at(-1)![1], frames - 1);
    for (let i = 1; i < r.length; i++) assert.equal(r[i][0], r[i - 1][1] + 1, "no gap, no overlap");
    const sizes = r.map(([a, b]: number[]) => b - a + 1);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
  }
  assert.deepEqual(chunkRanges(10, 2), [[0, 4], [5, 9]]);
});
