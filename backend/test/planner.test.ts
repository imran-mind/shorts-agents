import assert from "node:assert/strict";
import { test } from "node:test";
import { closeTimes, instant, planTimes, wall, type PlanInput, type Taken } from "../src/lib/planner.ts";

const ALL = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const base = (more: Partial<PlanInput> = {}): PlanInput => ({ way: "daily", count: 3, zone: "Asia/Kolkata", now: new Date("2026-12-28T04:00:00Z"), plan: { days: [...ALL], time: "19:00" }, usualTimes: ["09:00", "13:00", "19:00"], taken: [], ...more });
const days = (i: PlanInput) => planTimes(i).map((t) => t.day.slice(8));
const at = (day: string, time: string, zone = "Asia/Kolkata"): Taken => ({ platform: "x", day, at: instant(zone, day, time) });

test("each posting plan; busy days are skipped; the clicked day starts it", () => {
  assert.deepEqual(days(base()), ["28", "29", "30"]); // Monday
  assert.deepEqual(days(base({ plan: { days: ["Mon", "Wed", "Fri"], time: "19:00" } })), ["28", "30", "01"]);
  assert.deepEqual(days(base({ plan: { days: ["Mon"], time: "19:00" } })), ["28", "04", "11"]);
  assert.deepEqual(days(base({ taken: [at("2026-12-29", "08:00")] })), ["28", "30", "31"]);
  assert.deepEqual(days(base({ from: "2026-12-30" })), ["30", "31", "01"]);
  assert.deepEqual(planTimes(base()), planTimes(base()));
});

test("never a time in the past: today in the evening", () => {
  const evening = new Date("2026-12-28T15:00:00Z"); // 20:30 in Kolkata
  assert.deepEqual(days(base({ now: evening })), ["29", "30", "31"]);
  assert.deepEqual(planTimes(base({ way: "day", count: 2, now: evening })), [{ day: "2026-12-28", time: "21:00" }, { day: "2026-12-28", time: "22:00" }]);
});

test("all in one day: usual times first, then free hours; 8 posts", () => {
  assert.deepEqual(planTimes(base({ way: "day", from: "2026-12-29" })).map((t) => t.time), ["09:00", "13:00", "19:00"]);
  const eight = planTimes(base({ way: "day", count: 8, from: "2026-12-29" }));
  assert.equal(new Set(eight.map((t) => `${t.day} ${t.time}`)).size, 8);
  assert.ok(eight.every((t) => t.day === "2026-12-29" && t.time >= "07:00" && t.time <= "22:00"));
});

test("New York and Kolkata, over a clock change", () => {
  // The US clock goes forward on 14 March 2027: 19:00 stays 19:00.
  const got = planTimes(base({ count: 2, zone: "America/New_York", now: new Date("2027-03-13T12:00:00Z") }));
  assert.deepEqual(got.map((t) => t.time), ["19:00", "19:00"]);
  assert.equal(instant("America/New_York", got[1]!.day, "19:00") - instant("America/New_York", got[0]!.day, "19:00"), 23 * 3_600_000);
  assert.deepEqual(wall("America/New_York", new Date("2027-03-14T23:00:00Z")), { day: "2027-03-14", time: "19:00" });
  assert.deepEqual(wall("Asia/Kolkata", new Date("2027-03-14T23:00:00Z")), { day: "2027-03-15", time: "04:30" });
});

test("close times: the same platform less than 3 hours apart", () => {
  const close = closeTimes([at("2026-12-29", "13:00"), at("2026-12-29", "14:00"), { ...at("2026-12-29", "13:30"), platform: "linkedin" }, at("2026-12-29", "17:00")]);
  assert.deepEqual(close.map((c) => c.platform), ["x"]);
});
