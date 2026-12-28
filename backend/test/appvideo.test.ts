// S50.1 (#187): the story's video: in line, being made, ready, stopped.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { IdeaSet } from "../src/api/types.ts";
import type { RunData } from "../src/lib/schemas.ts";
import { runOfStory, videoNow } from "../src/lib/appvideo.ts";

const set = { story: { lines: [{ text: "One." }, { text: "Two." }] }, videoAsked: "2026-12-01T10:00:00.000Z" } as unknown as IdeaSet;
const run = (more: object) => ({ date: "2026-12-01", done: [], log: [], costUsd: 0, startedAt: "2026-12-01T10:00:01.000Z", ownScript: { text: "One.\nTwo." }, ...more }) as unknown as RunData;
const at = new Date("2026-12-01T10:30:00.000Z");

test("story video: found by its words, after it was asked for", () => {
  assert.ok(runOfStory(set, [run({})]));
  assert.equal(runOfStory(set, [run({ startedAt: "2026-11-30T00:00:00.000Z" })]), null);
});

test("story video: states", () => {
  assert.equal(videoNow({ set, run: null, running: false, place: 2, now: at }).place, 2);
  assert.equal(videoNow({ set, run: run({}), running: true, place: 0, now: at }).state, "making");
  assert.equal(videoNow({ set, run: run({ episode: "e1", render: { mp4: "a.mp4" } }), running: false, place: 0, now: at }).mp4, "a.mp4");
  assert.equal(videoNow({ set, run: run({ failed: "video" }), running: false, place: 0, now: at }).state, "stopped");
  assert.equal(videoNow({ set, run: run({ failed: "video" }), running: false, place: 0, now: at }).part, "making the voice and pictures");
  assert.equal(videoNow({ set, run: run({ failed: "script" }), running: false, place: 0, now: at }).part, "getting the story ready");
  assert.equal(videoNow({ set, run: null, running: false, place: 0, now: at }).state, "stopped");
});
