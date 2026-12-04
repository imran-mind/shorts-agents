import assert from "node:assert/strict";
import { test } from "node:test";
import type { ShortRow } from "@contract";
import { monthTitle, moveDay, weekDays, weekStart } from "./calendar.ts";
import { chartLayout } from "./chart.ts";

test("week strip: Monday-first weeks across months and years; title; keys move by day and week", () => {
  assert.equal(weekStart("2026-12-04"), "2026-11-30"); // a Friday → the Monday before, in November
  assert.equal(weekStart("2026-11-30"), "2026-11-30");
  assert.equal(weekStart("2027-01-03"), "2026-12-28"); // a Sunday ends the week
  assert.deepEqual(weekDays("2026-12-28"), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  assert.equal(monthTitle("2026-12-04"), "December 2026");
  assert.equal(moveDay("2026-11-30", "ArrowLeft"), "2026-11-29"); // into the previous week
  assert.equal(moveDay("2026-12-31", "ArrowRight"), "2027-01-01");
  assert.equal(moveDay("2026-12-04", "PageUp"), "2026-11-27");
  assert.equal(moveDay("2026-12-04", "PageDown"), "2026-12-11");
  assert.equal(moveDay("2026-12-04", "Home"), "2026-11-30");
  assert.equal(moveDay("2026-12-04", "End"), "2026-12-06");
  assert.equal(moveDay("2026-12-04", "ArrowUp"), null);
});

test("chartLayout: a bar per measured Short, 'soon' for the rest, normal and 3× lines, hit multiples", () => {
  const row = (episode: string, views: number | null, result: ShortRow["result"], multiple: number | null = null): ShortRow => ({ episode, title: `T ${episode}`, views, multiple, result });
  const c = chartLayout([row("e01", 200, "normal"), row("e02", 900, "hit", 4.5), row("e03", null, "pending")], 200, 800, 300);
  assert.equal(c.bars.length, 2);
  assert.equal(c.soon.length, 1);
  assert.equal(c.bars[1]!.cls, "b-hit");
  assert.equal(c.bars[1]!.mult, "4.5×");
  assert.ok(c.normal && c.normal.hitY < c.normal.y);
  assert.equal(c.grid.length, 5);
  assert.equal(c.grid[4]!.label, "900"); // rounded up to the next 100
  assert.equal(chartLayout([], 0, 800, 300).bars.length, 0);
});
