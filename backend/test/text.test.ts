import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesTopic, words } from "../src/lib/text.ts";

test("words: lower case, no stop words or punctuation, plural s removed", () => {
  assert.deepEqual([...words("Why do PHONES get hot?! 🔥 #shorts")], ["phone", "get", "hot", "short"]);
  assert.deepEqual([...words("glass bus gps")], ["glass", "bus", "gps"]); // "ss" and short words keep their s
});

test("matchesTopic: most of the topic's words in the title", () => {
  assert.equal(matchesTopic("Why your phone gets hot 🔥", "why phones get hot"), true);
  assert.equal(matchesTopic("How GPS knows where you are", "GPS accuracy"), false); // 1 of 2 words
  assert.equal(matchesTopic("GPS accuracy explained", "GPS accuracy"), true);
  assert.equal(matchesTopic("Anything at all", "the of and"), false); // a topic of only stop words never matches
});
