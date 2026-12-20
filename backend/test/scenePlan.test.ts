import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import type { ask } from "../src/lib/llm.ts";
import { checkPlan, cueInLine, fitPlan, MIN_SHOW, planScenes } from "../src/lib/scenePlan.ts";
import { cueTime } from "../video/src/timeline.ts";
import type { Timing } from "../video/src/types.ts";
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

test("fitPlan (S41.4): a cue the voice can't find, or one too late in its line, moves to the line's first word", () => {
  const w = (text: string, start: number, end: number, line: number, shown = text) => ({ text, shown, start, end, line });
  const timing: Timing = {
    duration: 5,
    lines: [{ s: 0, e: 2 }, { s: 2.3, e: 4.0 }, { s: 4.2, e: 4.6 }],
    words: [
      w("Your", 0, 0.3, 0), w("A", 0.3, 0.4, 0, "API"), w("P", 0.4, 0.5, 0, ""), w("I", 0.5, 0.6, 0, ""), w("leaks", 0.6, 1.0, 0),
      w("It", 2.3, 2.5, 1), w("only", 2.5, 2.9, 1), w("reads", 2.9, 3.5, 1), w("today.", 3.5, 4.0, 1),
      w("Done.", 4.2, 4.6, 2),
    ],
  };
  const plan: ScenePlan = {
    mood: "tense",
    scenes: [
      { line: 0, scene: "BigText", cueWord: "API", props: { text: "API" } },
      { line: 1, scene: "BigText", cueWord: "today", props: { text: "x" } }, // 0.5 s before the line ends: too late
      { line: 2, scene: "Takeaway", cueWord: "Done", props: { text: "y" } }, // a short line: nothing earlier to move to
    ],
  } as unknown as ScenePlan;
  const { plan: fitted, moved } = fitPlan(plan, timing);
  assert.deepEqual(moved, [{ line: 1, from: "today", to: "It" }]);
  assert.deepEqual(fitted.scenes.map((s) => s.cueWord), ["API", "It", "Done"]);
  assert.ok(4.0 - cueTime(timing, 1, "It") >= MIN_SHOW);
  assert.deepEqual(checkPlan(fitted, ["Your [A P I|API] leaks", "It only reads today.", "Done."]).filter((f) => /cue word/.test(f)), []);
  // A cue that isn't a timed word moves too (it would otherwise start at the line start + 0.3 s).
  const lost = fitPlan({ ...plan, scenes: [{ ...plan.scenes[0]!, cueWord: "server" }] } as ScenePlan, timing);
  assert.deepEqual(lost.moved, [{ line: 0, from: "server", to: "Your" }]);
});
