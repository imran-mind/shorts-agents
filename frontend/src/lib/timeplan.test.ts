import assert from "node:assert/strict";
import { test } from "node:test";
import { POSTING, postingOf, spreadNote } from "./timeplan.ts";

test("the words of the Time screen", () => {
  assert.equal(spreadNote([{ id: "a", day: "2026-12-28", times: {} }, { id: "b", day: "2027-01-02", times: {} }], "19:00"), "2 posts in 6 days, at 7:00 PM");
  assert.deepEqual(POSTING.map((p) => postingOf(p.days)), ["daily", "three", "weekly"]);
});
