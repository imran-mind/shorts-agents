import assert from "node:assert/strict";
import { test } from "node:test";
import { PLATFORMS, POST_TYPES, STATUSES } from "./status.ts";

test("status: the nine words, each its own text", () => {
  assert.deepEqual(Object.values(STATUSES).map((s) => s.label), ["Needs your check", "Approved", "Being made", "Video stopped", "Read the story", "Scheduled", "Posted", "Failed", "Not connected"]);
});

test("status: 4 platforms and 5 post types", () => {
  assert.equal(Object.keys(PLATFORMS).length, 4);
  assert.equal(Object.keys(POST_TYPES).length, 5);
});
