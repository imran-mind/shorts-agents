import assert from "node:assert/strict";
import { test } from "node:test";
import type { ShortRow } from "@contract";
import { moveDay } from "./calendar.ts";
import { chartLayout } from "./chart.ts";

test("moveDay: arrows by day and week, clamped to the month; Home / End; other keys none", () => {
  assert.equal(moveDay("2026-12-04", "ArrowLeft"), "2026-12-03");
  assert.equal(moveDay("2026-12-04", "ArrowUp"), "2026-12-01");
  assert.equal(moveDay("2026-12-28", "ArrowDown"), "2026-12-31");
  assert.equal(moveDay("2026-02-10", "End"), "2026-02-28");
  assert.equal(moveDay("2026-12-10", "Home"), "2026-12-01");
  assert.equal(moveDay("2026-12-10", "a"), null);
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
