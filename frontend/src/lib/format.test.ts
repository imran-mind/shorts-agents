import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, dayLabel, fmt, money, relDay, safeUrl, took, workLabel, ordinal, stepCostLine } from "./format.ts";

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

test("dayLabel: short weekday, day and month", () => {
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

test("ordinal: places in the line", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st", "111th"]);
});

test("stepCostLine: step, cost and model; a fallback says so (E23)", () => {
  assert.equal(stepCostLine({ step: "script", usd: 0.004, model: "GPT-6 Luna", fallback: false }), "Script · $0.004 · GPT-6 Luna");
  assert.equal(stepCostLine({ step: "factcheck", usd: 0.12, model: "Gemini 3.5 Flash-Lite", fallback: true }), "Fact check · $0.12 · Gemini 3.5 Flash-Lite (fallback)");
  assert.equal(stepCostLine({ step: "cover", usd: 0, model: null, fallback: false }), "Cover · $0.00");
});
