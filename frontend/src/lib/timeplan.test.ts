import assert from "node:assert/strict";
import { test } from "node:test";
import { POSTING, postingOf, spreadNote, doneTitle } from "./timeplan.ts";

test("the words of the Time screen", () => {
  assert.equal(spreadNote([{ id: "a", day: "2026-12-28", times: {} }, { id: "b", day: "2027-01-02", times: {} }], "19:00"), "2 posts in 6 days, at 7:00 PM");
  assert.deepEqual(POSTING.map((p) => postingOf(p.days)), ["daily", "three", "weekly"]);
});

test("Done's title for each mix", () => {
  assert.deepEqual([doneTitle(4, 0, 0), doneTitle(0, 4, 0), doneTitle(3, 1, 1), doneTitle(0, 0, 2)], ["4 posts scheduled", "4 posts on the way", "4 posts scheduled", "2 posts still need you. See them below."]);
  assert.equal(doneTitle(4, 0, 0, 4), "4 posts ready, reminders set");
  assert.equal(doneTitle(4, 0, 0, 1), "4 posts scheduled");
});
