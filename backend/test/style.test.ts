import assert from "node:assert/strict";
import { test } from "node:test";
import { pickStyle } from "../src/agents/style.ts";

const STYLES = [{ name: "box-world" }, { name: "neon" }, { name: "chapters" }];
const post = (style: string, i = 0) => ({ episode: `e${i}`, title: "t", style });

test("no history: the first configured style", () => {
  assert.equal(pickStyle(STYLES, []), "box-world");
});

test("the least used style among the last 3 posts wins", () => {
  assert.equal(pickStyle(STYLES, [post("box-world"), post("neon")]), "chapters");
  assert.equal(pickStyle(STYLES, [post("box-world"), post("chapters")]), "neon");
});

test("only the last styles.length posts count; ties go to config order", () => {
  // Older posts are all neon, but the last 3 use each style once: a tie, so box-world.
  const history = [post("neon", 1), post("neon", 2), post("neon", 3), post("box-world", 4), post("neon", 5), post("chapters", 6)];
  assert.equal(pickStyle(STYLES, history), "box-world");
});

test("posts with an unknown or missing style don't count", () => {
  assert.equal(pickStyle(STYLES, [{ episode: "e1", title: "t" }, post("retro"), post("box-world")]), "neon");
});
