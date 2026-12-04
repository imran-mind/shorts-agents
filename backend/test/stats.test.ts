import assert from "node:assert/strict";
import { test } from "node:test";
import { median, multiple } from "../src/lib/stats.ts";

test("median of an odd count is the middle value, whatever the order", () => {
  assert.equal(median([900, 100, 500]), 500);
  assert.equal(median([7]), 7);
});

test("median of an even count is the mean of the two middle values", () => {
  assert.equal(median([400, 100, 300, 200]), 250);
  assert.equal(median([1, 2]), 1.5);
});

test("median of nothing is null, and the input isn't changed", () => {
  assert.equal(median([]), null);
  const values = [3, 1, 2];
  median(values);
  assert.deepEqual(values, [3, 1, 2]);
});

test("multiple is views ÷ median to 2 decimals, null without a usable median", () => {
  assert.equal(multiple(3000, 1000), 3);
  assert.equal(multiple(1000, 3000), 0.33);
  assert.equal(multiple(500, null), null);
  assert.equal(multiple(500, 0), null);
});
