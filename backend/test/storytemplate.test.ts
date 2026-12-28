import { test } from "node:test";
import assert from "node:assert/strict";
import { storyPrompt } from "../src/lib/storyjob.ts";
import { jobKey } from "../src/lib/appjobs.ts";
import type { IdeaSet } from "../src/api/types.ts";

test("S50.4: a template picked for the video shapes the story and writes it again", () => {
  const set = { idea: "Chords", sources: [], points: [], language: "en" } as unknown as IdeaSet;
  const picked = { ...set, videoTemplate: "myth-vs-fact" };
  assert.doesNotMatch(storyPrompt(set, "English"), /Template:/);
  assert.match(storyPrompt(picked, "English"), /^Template: /);
  assert.notEqual(jobKey(set, "story"), jobKey(picked, "story"));
});
