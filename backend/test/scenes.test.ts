import assert from "node:assert/strict";
import { test } from "node:test";
import { SCENE_NAMES, SHOWCASE_SCENES, sceneEntrySchema, scenePlanSchema } from "../src/lib/scenes.ts";
import { SAMPLE_SCENES } from "../video/src/scenes/samples.ts";

test("every scene type has a gallery sample, and every sample matches its schema", () => {
  assert.deepEqual(new Set(SAMPLE_SCENES.map((s) => s.scene)), new Set([...SCENE_NAMES, ...SHOWCASE_SCENES])); // E38: the showcase scenes too
  for (const s of SAMPLE_SCENES) assert.ok(sceneEntrySchema.safeParse(s).success, s.scene);
});

test("the scene schemas reject bad props", () => {
  const bad = [
    { line: 0, scene: "Steps", cueWord: "x", props: { steps: ["only one"] } },
    { line: 0, scene: "IconPop", cueWord: "x", props: { icon: "apple-logo", label: "x" } },
    { line: 0, scene: "CodeBlock", cueWord: "x", props: { title: "t", code: Array(9).fill("x"), highlight: 0, verdict: "bad" } },
    { line: 0, scene: "Nope", cueWord: "x", props: {} },
  ];
  for (const b of bad) assert.equal(sceneEntrySchema.safeParse(b).success, false, JSON.stringify(b).slice(0, 60));
  assert.equal(scenePlanSchema.safeParse({ mood: "angry", scenes: [] }).success, false);
});
