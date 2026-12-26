import assert from "node:assert/strict";
import { test } from "node:test";
import { canPress, stepFrom, stepsFor } from "./steps.ts";

test("steps: each path, with and without a video", () => {
  assert.deepEqual(stepsFor("week", ["text", "video"]), ["share", "plan", "story", "check", "time", "done"]);
  assert.deepEqual(stepsFor("week", ["text", "pdf"]), ["share", "plan", "check", "time", "done"]);
  assert.deepEqual(stepsFor("week", []), ["share", "plan", "story", "check", "time", "done"]);
  assert.deepEqual(stepsFor("video", []), ["share", "story", "check", "time", "done"]);
  assert.deepEqual(stepsFor("one", []), ["share", "check", "time", "done"]);
  assert.deepEqual(stepsFor("write", []), ["share", "write", "time", "done"]);
});

test("steps: only finished ones can be pressed, none on Done; an unknown step is the first", () => {
  const s = stepsFor("one", []);
  assert.equal(canPress(s, "time", "check"), true);
  assert.equal(canPress(s, "check", "time"), false);
  assert.equal(canPress(s, "done", "share"), false);
  assert.equal(stepFrom(s, "plan"), "share");
  assert.equal(stepFrom(s, "time"), "time");
});
