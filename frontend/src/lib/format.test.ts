import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, dayLabel, fmt, money, monthCells, relDay, safeUrl, shiftMonth, took, workLabel } from "./format.ts";

test("workLabel: the verb of the button's text, a generic label otherwise, none for icons", () => {
  assert.equal(workLabel("Save"), "Saving…");
  assert.equal(workLabel("Approve e04 v1"), "Approving…");
  assert.equal(workLabel("Find my chat ID"), "Checking…");
  assert.equal(workLabel("Discard changes"), "Working…");
  assert.equal(workLabel("+"), "");
});

test("money and time to make", () => {
  assert.equal(money(1.0612), "$1.06");
  assert.equal(money(0.004), "$<0.01");
  assert.equal(money(0), "$0.00");
  assert.equal(took(780_000), "13 min");
  assert.equal(took(780_000, true), "≈ 13 min");
  assert.equal(took(20_000), "< 1 min");
  assert.equal(took(3_900_000), "1 h 5 min");
  assert.equal(took(null), "—");
  assert.equal(fmt(12345.6), "12,346");
  assert.equal(fmt(null), "—");
});

test("calendar: Monday-first cells, month shifts across years, day labels", () => {
  const dec = monthCells("2026-12"); // 1 Dec 2026 is a Tuesday
  assert.equal(dec.length, 1 + 31);
  assert.equal(dec[0], null);
  assert.equal(dec[1], "2026-12-01");
  assert.equal(dec.at(-1), "2026-12-31");
  assert.equal(monthCells("2027-02").length, 0 + 28); // 1 Feb 2027 is a Monday
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(dayLabel("2026-12-04"), "Fri 4 Dec");
});

test("safeUrl: only https links", () => {
  assert.equal(safeUrl("https://arxiv.org/abs/1"), "https://arxiv.org/abs/1");
  assert.equal(safeUrl("javascript:alert(1)"), null);
  assert.equal(safeUrl("http://x.example"), null);
  assert.equal(safeUrl(undefined), null);
});

test("addDays and relDay: across months and years; Today / Tomorrow / a date", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(relDay("2026-12-05", "2026-12-05"), "Today");
  assert.equal(relDay("2026-12-06", "2026-12-05"), "Tomorrow");
  assert.equal(relDay("2026-12-07", "2026-12-05"), "Mon 7 Dec");
});
