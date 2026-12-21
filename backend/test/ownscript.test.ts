// E42 (issue #112): "Use my own script": cleaning, length check, lines, and the report-only fact check.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkOwnScript, cleanScriptText, detectLanguage, lengthProblem, OWN_SCRIPT_MAX_CHARS, scriptFromText, splitLines, voiceProblem, wordCount } from "../src/lib/ownscript.ts";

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

test("checkOwnScript: the Short's limits at 2.6 words a second (2:58 max)", () => {
  // 2.6 w/s: 390 words = 150 s (green), 391 = 150.4 s (amber), 462 = 177.7 s (amber, the limit), 463 = 178.1 s (red).
  assert.equal(checkOwnScript("", 2.6).status, "empty");
  assert.equal(checkOwnScript(words(10), 2.6).status, "short"); // ~3.8 s
  assert.equal(checkOwnScript(words(390), 2.6).status, "fits");
  assert.equal(checkOwnScript(words(391), 2.6).status, "tight");
  assert.equal(checkOwnScript(words(462), 2.6).status, "tight");
  assert.equal(checkOwnScript(words(463), 2.6).status, "long");
  assert.equal(OWN_SCRIPT_MAX_CHARS, 5000);
  assert.equal(wordCount(" a  b\nc "), 3);
});

test("lengthProblem: a message for the creator, null when it fits", () => {
  assert.equal(lengthProblem(checkOwnScript(words(260), 2.6)), null);
  assert.match(lengthProblem(checkOwnScript(words(470), 2.6))!, /Shorten it to fit a 2:58 Short/);
  assert.match(lengthProblem(checkOwnScript(words(10), 2.6))!, /at least 10 seconds/);
});

test("scriptFromText: the title from the creator, else the start of the first line; lines as written", () => {
  const s = scriptFromText("Blue whales are the largest animals. They eat krill.", undefined);
  assert.equal(s.title, "Blue whales are the largest animals.");
  assert.deepEqual(s.lines, ["Blue whales are the largest animals.", "They eat krill."]);
  assert.equal(scriptFromText("x", "My Title").title, "My Title");
  assert.ok(scriptFromText("!!!", undefined).slug.length > 0);
});

test("voiceProblem: the final video is never past 2:58; the voice fits up to 178 s", () => {
  assert.equal(voiceProblem(178), null);
  assert.equal(voiceProblem(177.9), null);
  assert.match(voiceProblem(178.5) ?? "", /past the 2:58 limit\. Nothing was cut/);
});
