import assert from "node:assert/strict";
import { test } from "node:test";
import { captionAt, chapterOf, cueTime, lineAt, phrases, unitsOf } from "../video/src/timeline.ts";
import type { Timing } from "../video/src/types.ts";

const w = (text: string, start: number, line: number, shown = text) => ({ text, shown, start, end: start + 0.2, line });
const TIMING: Timing = {
  words: [
    w("Your", 0.1, 0), w("A", 0.3, 0, "API."), w("P", 0.5, 0, ""), w("I", 0.7, 0, ""),
    w("It", 1.2, 1), w("only", 1.4, 1), w("reads.", 1.6, 1), w("No", 1.8, 1), w("signature", 2.0, 1), w("check,", 2.2, 1), w("no", 2.4, 1), w("expiry", 2.6, 1),
  ],
  lines: [{ s: 0.1, e: 0.9 }, { s: 1.2, e: 2.8 }],
  duration: 3,
};

test("lineAt: line 0 before speech, then the last line that started", () => {
  assert.deepEqual([0, 0.5, 1.0, 1.19, 1.3, 9].map((t) => lineAt(TIMING, t)), [0, 0, 0, 1, 1, 1]);
});

test("unitsOf merges markup words into one shown unit", () => {
  assert.deepEqual(unitsOf(TIMING.words, 0), [{ shown: "Your", start: 0.1, end: 0.1 + 0.2 }, { shown: "API.", start: 0.3, end: 0.7 + 0.2 }]);
});

test("phrases break after punctuation and at the max; a lonely last word joins the phrase before", () => {
  const groups = phrases(unitsOf(TIMING.words, 1)).map((p) => p.map((u) => u.shown).join(" "));
  assert.deepEqual(groups, ["It only reads.", "No signature check,", "no expiry"]);
  const long = phrases(Array.from({ length: 7 }, (_, i) => ({ shown: `w${i}`, start: i, end: i })), 6);
  assert.deepEqual(long.map((p) => p.length), [7]);
});

test("captionAt shows the current phrase with the word being said highlighted", () => {
  assert.deepEqual(captionAt(TIMING, 0).active, -1);
  const at = captionAt(TIMING, 2.05);
  assert.deepEqual([at.phrase.map((u) => u.shown), at.active], [["No", "signature", "check,"], 1]);
  assert.equal(captionAt(TIMING, 0.75).phrase.at(-1)?.shown, "API.");
});

test("cueTime finds the cue word by spoken or shown text, else a beat after the line starts", () => {
  assert.equal(cueTime(TIMING, 1, "signature"), 2.0);
  assert.equal(cueTime(TIMING, 0, "API"), 0.3);
  assert.equal(cueTime(TIMING, 1, "Expiry!"), 2.6);
  assert.equal(cueTime(TIMING, 1, "missing"), 1.5);
});

test("chapter labels", () => {
  assert.deepEqual([0, 1, 3, 8, 9, 14].map((l) => chapterOf(l, 15)), ["Watch this", "The problem", "How it works", "How it works", "The catch", "The catch"]);
});
