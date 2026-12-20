import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanText, detectLanguage, estimateLine, estimateSeconds, lengthStatus, problemOf } from "./ownScript.ts";

const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");

test("cleanText keeps line breaks and strips tags", () => {
  assert.equal(cleanText("<b>Hi</b>  there\r\n\r\n\r\n\nnext"), "Hi there\n\nnext");
});

test("detectLanguage: Devanagari is Hinglish", () => {
  assert.equal(detectLanguage("Hello"), "english");
  assert.equal(detectLanguage("नमस्ते दोस्तो"), "hinglish");
});

test("length states follow the 100 s green and 120 s limits", () => {
  assert.equal(lengthStatus(0, 0), "empty");
  assert.equal(lengthStatus(3.8, 10), "short");
  assert.equal(lengthStatus(estimateSeconds(words(260), "english"), 260), "fits");
  assert.equal(lengthStatus(estimateSeconds(words(300), "english"), 300), "tight");
  assert.equal(lengthStatus(estimateSeconds(words(377), "english"), 377), "long");
});

test("estimate line and the problem message", () => {
  assert.equal(estimateLine(0, 0), "");
  assert.equal(estimateLine(84.6, 220), "≈ 85 sec / 120 sec max · 220 words");
  assert.match(problemOf("long", 145) ?? "", /Shorten it to fit a 120-second Short/);
  assert.equal(problemOf("fits", 50), null);
});
