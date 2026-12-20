// E42 (issue #112): "Use my own script": cleaning, length check, lines, and the report-only fact check.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyFactDecisions, flaggedLines, factReviewBodySchema, verdictOf, type FlagLike } from "../src/lib/ownscript.ts";
import { checkOwnScript, cleanScriptText, detectLanguage, lengthProblem, scriptFromText, splitLines, wordCount } from "../src/lib/ownscript.ts";

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

test("cleanScriptText strips HTML and formatting, keeps line breaks and Devanagari", () => {
  assert.equal(cleanScriptText("<p><b>नमस्ते</b> दोस्तो</p>\r\n\r\n\r\n\nNext line"), "नमस्ते दोस्तो\n\nNext line");
  assert.equal(cleanScriptText("  one   two  \n\n\n\nthree  "), "one two\n\nthree");
  assert.equal(cleanScriptText("x < y > z stays"), "x < y > z stays");
});

test("detectLanguage: Devanagari means Hinglish, else English", () => {
  assert.equal(detectLanguage("Hello there"), "english");
  assert.equal(detectLanguage("Hello, यह एक टेस्ट है"), "hinglish");
});

test("splitLines: paragraphs, then sentence ends (Latin and danda)", () => {
  assert.deepEqual(splitLines("First one. Second one!\nThird? नया वाक्य। End"), ["First one.", "Second one!", "Third?", "नया वाक्य।", "End"]);
  assert.deepEqual(splitLines("   \n  "), []);
});

test("checkOwnScript: the Short's limits at 2.6 words a second", () => {
  // 2.6 w/s: 260 words = 100 s (green), 262 = 100.8 s (amber), 312 = 120 s (amber, the limit), 320 = 123 s (red).
  assert.equal(checkOwnScript("", 2.6).status, "empty");
  assert.equal(checkOwnScript(words(10), 2.6).status, "short"); // ~3.8 s
  assert.equal(checkOwnScript(words(260), 2.6).status, "fits");
  assert.equal(checkOwnScript(words(262), 2.6).status, "tight");
  assert.equal(checkOwnScript(words(312), 2.6).status, "tight");
  assert.equal(checkOwnScript(words(320), 2.6).status, "long");
  assert.equal(wordCount(" a  b\nc "), 3);
});

test("lengthProblem: a message for the creator, null when it fits", () => {
  assert.equal(lengthProblem(checkOwnScript(words(260), 2.6)), null);
  assert.match(lengthProblem(checkOwnScript(words(377), 2.6))!, /Shorten it to fit a 120-second Short/);
  assert.match(lengthProblem(checkOwnScript(words(10), 2.6))!, /at least 10 seconds/);
});

test("scriptFromText: the title from the creator, else the start of the first line; lines as written", () => {
  const s = scriptFromText("Blue whales are the largest animals. They eat krill.", undefined);
  assert.equal(s.title, "Blue whales are the largest animals.");
  assert.deepEqual(s.lines, ["Blue whales are the largest animals.", "They eat krill."]);
  assert.equal(scriptFromText("x", "My Title").title, "My Title");
  assert.ok(scriptFromText("!!!", undefined).slug.length > 0);
});

// ---------- Phase 2 (S42.3) ----------

const L = ["First claim here.", "Second line is fine.", "Third claim wrong."];
const F: FlagLike[] = [
  { line: 0, claim: "a", problem: "old number", fix: "Corrected first claim.", severity: "major" },
  { line: 2, claim: "c", problem: "needs a source", fix: "", severity: "minor" },
];

test("flaggedLines: every flag on a real line, once, in order", () => {
  assert.deepEqual(flaggedLines([...F, { ...F[0]!, line: 99 }], 3), [0, 2]);
  assert.equal(verdictOf(F[0]!), "incorrect");
  assert.equal(verdictOf(F[1]!), "unclear");
});

test("applyFactDecisions: fix, keep and edit change only their own lines", () => {
  const out = applyFactDecisions(L, F, [
    { line: 0, choice: "fix" },
    { line: 2, choice: "edit", text: "My own sourced version." },
  ]);
  assert.deepEqual(out.lines, ["Corrected first claim.", "Second line is fine.", "My own sourced version."]);
  assert.equal(out.changes.length, 2);
  const kept = applyFactDecisions(L, F, [{ line: 0, choice: "keep" }, { line: 2, choice: "keep" }]);
  assert.deepEqual(kept.lines, L);
  assert.equal(kept.changes.length, 0);
});

test("applyFactDecisions refuses: a missing decision, an unflagged line, no fix to accept, an empty edit", () => {
  assert.throws(() => applyFactDecisions(L, F, [{ line: 0, choice: "keep" }]), /Decide on every flagged claim \(line 3\)/);
  assert.throws(() => applyFactDecisions(L, F, [{ line: 1, choice: "keep" }, { line: 0, choice: "keep" }, { line: 2, choice: "keep" }]), /no flagged claim/);
  assert.throws(() => applyFactDecisions(L, F, [{ line: 0, choice: "keep" }, { line: 2, choice: "fix" }]), /no suggested fix/);
  assert.throws(() => applyFactDecisions(L, F, [{ line: 0, choice: "edit", text: "  " }, { line: 2, choice: "keep" }]), /write your version/);
});

test("factReviewBodySchema: decisions with a valid choice", () => {
  assert.equal(factReviewBodySchema.safeParse({ decisions: [{ line: 0, choice: "fix" }] }).success, true);
  assert.equal(factReviewBodySchema.safeParse({ decisions: [{ line: 0, choice: "delete" }] }).success, false);
});
