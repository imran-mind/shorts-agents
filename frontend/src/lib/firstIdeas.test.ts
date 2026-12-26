import assert from "node:assert/strict";
import { test } from "node:test";
import { firstIdeas } from "./firstIdeas.ts";

test("first ideas: the user's topic, no topic, long and non-English topics", () => {
  assert.equal(firstIdeas("home cooking").ideas[1], "Home cooking, explained in one minute");
  assert.equal(firstIdeas("  ").title, "Need an idea? Try one of these");
  assert.ok(firstIdeas("very ".repeat(30)).title.length < 85);
  assert.equal(firstIdeas("गिटार").ideas[0], "3 mistakes beginners make with गिटार");
});
