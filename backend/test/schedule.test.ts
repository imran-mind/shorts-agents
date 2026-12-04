import assert from "node:assert/strict";
import { test } from "node:test";
import { nextSlot, parseSlot, slotLabel, tzOffsetMinutes, zonedTime } from "../src/lib/schedule.ts";

const IST = "Asia/Kolkata";
const SCHEDULE = ["Mon 19:00", "Wed 19:00", "Fri 19:00"];

test("timezone offsets and wall-clock times", () => {
  assert.equal(tzOffsetMinutes(IST, new Date("2026-12-04T00:00:00Z")), 330);
  assert.equal(zonedTime(IST, 2026, 11, 7, 19, 0).toISOString(), "2026-12-07T13:30:00.000Z");
  // New York: winter EST (-5h), summer EDT (-4h)
  assert.equal(zonedTime("America/New_York", 2026, 0, 5, 19, 0).toISOString(), "2026-01-06T00:00:00.000Z");
  assert.equal(zonedTime("America/New_York", 2026, 6, 6, 19, 0).toISOString(), "2026-07-06T23:00:00.000Z");
});

test("parseSlot", () => {
  assert.deepEqual(parseSlot("Wed 19:00"), { day: 3, hh: 19, mm: 0 });
  assert.throws(() => parseSlot("Wednesday 7pm"), /must look like "Mon 19:00"/);
});

test("nextSlot: the next slot after an hour's lead, skipping taken slots and notBefore", () => {
  const fri = new Date("2026-12-04T10:00:00Z"); // Fri 15:30 IST
  assert.equal(nextSlot(SCHEDULE, IST, fri).toISOString(), "2026-12-04T13:30:00.000Z"); // Fri 19:00 IST
  const late = new Date("2026-12-04T13:00:00Z"); // Fri 18:30 IST: under an hour before the slot
  assert.equal(nextSlot(SCHEDULE, IST, late).toISOString(), "2026-12-07T13:30:00.000Z"); // Mon
  assert.equal(nextSlot(SCHEDULE, IST, fri, { taken: [new Date("2026-12-04T13:30:00Z")] }).toISOString(), "2026-12-07T13:30:00.000Z");
  assert.equal(nextSlot(SCHEDULE, IST, fri, { notBefore: "2026-12-10T00:00:00Z" }).toISOString(), "2026-12-11T13:30:00.000Z");
  assert.equal(slotLabel(new Date("2026-12-07T13:30:00Z"), IST), "Mon 7 Dec, 19:00");
});

test("publishSlot: 30 min lead, posted slots taken, week wrap", async () => {
  const { publishSlot } = await import("../src/lib/schedule.ts");
  const publish = { schedule: SCHEDULE, timezone: IST, notBefore: null };
  // Fri 18:40 IST: 20 min before the Fri slot, so Monday.
  assert.equal(publishSlot(publish, [], new Date("2026-12-04T13:10:00Z")).toISOString(), "2026-12-07T13:30:00.000Z");
  // Fri 18:20 IST: 40 min before, so today.
  assert.equal(publishSlot(publish, [], new Date("2026-12-04T12:50:00Z")).toISOString(), "2026-12-04T13:30:00.000Z");
  // Sat: wraps to Monday; Mon and Wed taken: Friday.
  const sat = new Date("2026-12-05T06:00:00Z");
  const posted = [{ postAt: "2026-12-07T13:30:00.000Z" }, { postAt: "2026-12-09T13:30:00.000Z" }, { postAt: "bad" }, {}];
  assert.equal(publishSlot(publish, posted, sat).toISOString(), "2026-12-11T13:30:00.000Z");
});
