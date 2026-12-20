import assert from "node:assert/strict";
import { test } from "node:test";
import { decisionsBody, decisionsReady, verdictLabel, type FactRow } from "./factReview.ts";

const row = (over: Partial<FactRow>): FactRow => ({ line: 0, text: "", canFix: true, ...over });

test("verdict labels", () => {
  assert.equal(verdictLabel("major"), "❌ Likely incorrect");
  assert.equal(verdictLabel("minor"), "⚠️ Needs a source");
});

test("every flagged claim needs a choice that can be made", () => {
  assert.equal(decisionsReady([row({ line: 1, choice: "keep" }), row({ line: 2 })]), false, "no choice yet");
  assert.equal(decisionsReady([row({ line: 1, choice: "fix" }), row({ line: 2, choice: "keep" })]), true);
  assert.equal(decisionsReady([row({ choice: "fix", canFix: false })]), false, "no suggested fix to accept");
  assert.equal(decisionsReady([row({ choice: "edit", text: "   " })]), false, "empty edit");
  assert.equal(decisionsReady([row({ choice: "edit", text: "My words" })]), true);
});

test("the body is one decision per line, in order, with edited text trimmed", () => {
  assert.deepEqual(decisionsBody([row({ line: 3, choice: "keep" }), row({ line: 1, choice: "edit", text: " New words " })]), {
    decisions: [
      { line: 1, choice: "edit", text: "New words" },
      { line: 3, choice: "keep" },
    ],
  });
});
