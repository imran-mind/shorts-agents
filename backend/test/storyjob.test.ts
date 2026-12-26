// S48.4 (#178): a wrong line is rewritten before the user sees the story; one that stays wrong fails.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { IdeaSet } from "../src/api/types.ts";
import { scenesFor, SCENES, storyWork } from "../src/lib/storyjob.ts";

const set = { idea: "scales", points: [], sources: [] } as unknown as IdeaSet;
const lines = () => Array.from({ length: SCENES }, (_, i) => ({ text: `line ${i + 1}`, picture: "p" }));
const fake = (flagged: number) => {
  let checks = 0;
  return (async (_p: string, schema: { parse(v: unknown): unknown }, o: { label: string }) => ({
    data: schema.parse(o.label === "writing your story" ? { lines: lines() } : { flags: ++checks <= flagged ? [{ line: 2, major: true, problem: "wrong", fix: "right" }] : [], cautions: [], sources: ["https://example.com", "http://x"] }),
    usage: { usd: 0, ms: 1 },
  })) as never;
};

test("story: a flagged line is replaced, then checked again", async () => {
  const got = await storyWork(fake(1), "Spanish")(set, async () => {});
  assert.deepEqual([got.story!.lines[1]!.text, got.story!.sources], ["right", ["https://example.com"]]);
});

test("story: still wrong after two rewrites fails", async () => {
  await assert.rejects(storyWork(fake(9), "English")(set, async () => {}));
});

test("story: the length sets the number of scenes", () => {
  assert.deepEqual([30, 60, 120].map(scenesFor), [6, 12, 24]);
});
