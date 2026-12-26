import assert from "node:assert/strict";
import { test } from "node:test";
import { dayTimeText, timeText, whenText } from "./when.ts";

test("when: 12 and 24 hour", () => {
  assert.equal(timeText("00:05", "12"), "12:05 AM");
  assert.equal(timeText("12:00", "12"), "12:00 PM");
  assert.equal(timeText("19:00", "24"), "19:00");
  assert.equal(dayTimeText("2026-12-24", "19:00", "12"), "Thu 24 Dec, 7:00 PM");
});

test("when: daylight saving days", () => {
  // London jumps from 1:00 to 2:00 on 28 Mar 2027 and back on 31 Oct 2027.
  assert.equal(whenText("2027-03-28T00:59:00Z", "24", "Europe/London"), "Sun 28 Mar, 00:59");
  assert.equal(whenText("2027-03-28T01:00:00Z", "24", "Europe/London"), "Sun 28 Mar, 02:00");
  assert.equal(whenText("2027-10-31T00:30:00Z", "24", "Europe/London"), "Sun 31 Oct, 01:30");
  assert.equal(whenText("2027-10-31T01:30:00Z", "24", "Europe/London"), "Sun 31 Oct, 01:30");
});
