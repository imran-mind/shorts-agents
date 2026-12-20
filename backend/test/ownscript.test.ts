// E42 (issue #112): "Use my own script": cleaning, length check, lines, and the report-only fact check.
import assert from "node:assert/strict";
import { test } from "node:test";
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
