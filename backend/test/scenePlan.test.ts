import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import type { ask } from "../src/lib/llm.ts";
import { checkPlan, cueInLine, planScenes } from "../src/lib/scenePlan.ts";
import type { ScenePlan } from "../src/lib/scenes.ts";
import { cfg } from "../src/lib/store.ts";

const LINES = ["Your [A P I|API] leaks tokens. Why?", "It only reads the payload.", "So check the header, not the payload."];
const big = (line: number, cueWord: string) => ({ line, scene: "BigText" as const, cueWord, props: { text: "x" } });
const end = (line: number, cueWord: string) => ({ line, scene: "Takeaway" as const, cueWord, props: { text: "x" } });
const GOOD: ScenePlan = { mood: "curious", scenes: [end(2, "header"), big(0, "API"), big(1, "payload")] };

test("cue words match spoken or shown words, loosely", () => {
  assert.equal(cueInLine("API", LINES[0] as string), true); // shown side
  assert.equal(cueInLine("tokens!", LINES[0] as string), true);
  assert.equal(cueInLine("pay", LINES[1] as string), true); // part of "payload"
  assert.equal(cueInLine("it", LINES[0] as string), false);
  assert.equal(cueInLine("", LINES[0] as string), false);
});

test("a plan with one scene per line, real cue words and Takeaway last passes", () => {
  assert.deepEqual(checkPlan(GOOD, LINES), []);
  // An older episode's plan (LoopEnd last) still passes, so it can be edited.
  const old: ScenePlan = { ...GOOD, scenes: [{ line: 2, scene: "LoopEnd", cueWord: "header", props: { text: "x" } }, ...GOOD.scenes.slice(1)] };
  assert.deepEqual(checkPlan(old, LINES), []);
});

test("missing, doubled and extra lines, bad cues, highlight and last scene are caught", () => {
  const bad: ScenePlan = {
    mood: "calm",
    scenes: [
      big(0, "banana"), big(0, "API"), big(2, "header"), big(5, "x"),
      { line: 1, scene: "CodeBlock", cueWord: "reads", props: { title: "t", code: ["a"], highlight: 3, verdict: "bad" } },
    ],
  };
  assert.deepEqual(checkPlan(bad, LINES), [
    "line 0 has 2 scenes; exactly one per line",
    'line 0: cue word "banana" is not a word in that line',
    "scene for line 5, but the script has lines 0 to 2",
    "line 1: CodeBlock highlight 3 but only 1 code lines",
    "the last line (2) must use Takeaway, not BigText",
  ]);
});

test("planScenes sends the guide and script, orders the plan, retries once with the failures", async () => {
  const prompts: string[] = [];
  const answers = [{ ...GOOD, scenes: GOOD.scenes.slice(1) }, GOOD];
  const fakeAsk = (async (text: string, schema: { parse(v: unknown): unknown }) => {
    prompts.push(text);
    return { data: schema.parse(answers[prompts.length - 1]), usage: { usd: 0.03, ms: 10 } };
  }) as typeof ask;
  let cost = 0;
  const deps = { cfg, ask: fakeAsk, videoDir: join(import.meta.dirname, "..", "video"), onCost: (usd: number) => (cost += usd) };
  const plan = await planScenes({ title: "T", lines: LINES }, deps);
  assert.deepEqual(plan.scenes.map((s) => s.line), [0, 1, 2]);
  assert.match(prompts[0] ?? "", /# Production guide/);
  assert.match(prompts[0] ?? "", /^0: Your API leaks tokens\. Why\?$/m);
  assert.doesNotMatch(prompts[0] ?? "", /\{\{/);
  assert.match(prompts[1] ?? "", /broke these rules\. Fix every one:\n- line 2 has no scene/);
  assert.equal(cost.toFixed(2), "0.06");

  answers.splice(0, 2, answers[0] as ScenePlan, answers[0] as ScenePlan);
  prompts.length = 0;
  await assert.rejects(planScenes({ title: "T", lines: LINES }, deps), /still breaks the rules after a retry: line 2 has no scene/);
});
