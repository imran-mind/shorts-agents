import { test } from "node:test";
import assert from "node:assert/strict";
import { approveText, changedLines, isSensitiveCategory, linesOf, sortedFactors } from "./safety.ts";

test("linesOf drops blanks and tidies spaces", () => {
  assert.deepEqual(linesOf("  Hook  line \n\n second\r\nthird  "), ["Hook line", "second", "third"]);
});

test("changedLines counts edits, adds and removals", () => {
  assert.equal(changedLines(["a", "b", "c"], ["a", "b", "c"]), 0);
  assert.equal(changedLines(["a", "b", "c"], ["a", "x", "c"]), 1);
  assert.equal(changedLines(["a", "b"], ["a", "b", "c", "d"]), 2);
  assert.equal(approveText(["a"], ["a"]), "Approve script");
  assert.equal(approveText(["a"], ["b"]), "Approve with 1 changed line");
});

test("sortedFactors puts risks first", () => {
  const f = sortedFactors([
    { id: "a", level: "ok", text: "" },
    { id: "b", level: "risk", text: "" },
    { id: "c", level: "warn", text: "" },
  ]);
  assert.deepEqual(f.map((x) => x.id), ["b", "c", "a"]);
});

test("sensitive categories", () => {
  assert.equal(isSensitiveCategory("finance"), true);
  assert.equal(isSensitiveCategory("tech"), false);
  assert.equal(isSensitiveCategory(null), false);
});

test("the guide has the same sections in English and Hindi, and no promise", async () => {
  const { GUIDE } = await import("./guide.ts");
  assert.deepEqual(GUIDE.en.sections.map((s) => s.id), GUIDE.hi.sections.map((s) => s.id));
  const all = JSON.stringify(GUIDE.en);
  assert.doesNotMatch(all, /guarantee(d|s)? (monetization|approval)|will be monetized/i);
});
