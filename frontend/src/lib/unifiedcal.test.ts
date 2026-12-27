import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "@contract";
import { closeInDay, dayCards, mondayOf, monthDays, shiftMonth, weekTitle } from "./unifiedcal.ts";

test("a week across two months and two years", () => {
  assert.equal(mondayOf("2026-12-27"), "2026-12-21");
  assert.equal(weekTitle("2026-12-21"), "21 to 27 December");
  assert.equal(weekTitle("2026-11-30"), "30 November to 6 December");
  assert.equal(weekTitle("2026-12-28"), "28 December to 3 January");
});

test("early to late; 5 posts all show, 6 show 4 and +2", () => {
  const post = (time: string) => ({ day: "2026-12-21", platforms: ["x"], times: { x: time }, createdAt: "" }) as unknown as AppPost;
  const five = ["19:00", "09:00", "13:00", "13:00", "08:00"].map(post);
  assert.deepEqual(dayCards(five, "2026-12-21").shown.map((p) => p.times.x), ["08:00", "09:00", "13:00", "13:00", "19:00"]);
  const six = dayCards([...five, post("10:00")], "2026-12-21");
  assert.deepEqual([six.shown.length, six.more], [4, 2]);
});

test("months of 5 and 6 weeks, and a year change", () => {
  assert.deepEqual([monthDays("2026-12-15").length, monthDays("2026-12-15")[0], monthDays("2026-12-15").at(-1)], [35, "2026-11-30", "2027-01-03"]);
  assert.equal(monthDays("2026-08-01").length, 42);
  assert.deepEqual([shiftMonth("2026-12-31", 1), shiftMonth("2027-01-31", -1)], ["2027-01-01", "2026-12-01"]);
});

test("close times: one platform, under 3 hours", () => {
  const post = (platform: string, time: string) => ({ platforms: [platform], times: { [platform]: time } }) as unknown as AppPost;
  assert.deepEqual(closeInDay([post("x", "09:00"), post("x", "11:59"), post("linkedin", "09:30"), post("x", "15:00")]), [{ platform: "x", first: "09:00", second: "11:59" }]);
});
