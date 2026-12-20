// S41.1 (E41): where the time goes: sub-step collection, the per-step table and the critical path.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claudeTokens } from "../src/lib/llm.ts";
import { createStore } from "../src/lib/store.ts";
import { beginSubTimings, criticalPath, endSubTimings, noteLlm, stats, timed, timingsReport, timingsText, type SubTiming } from "../src/lib/timings.ts";
import { runPipeline } from "../src/pipeline.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("stats: median, p90 and mean", () => {
  assert.deepEqual(stats([]), { n: 0, medianMs: 0, p90Ms: 0, meanMs: 0 });
  assert.deepEqual(stats([30, 10, 20]), { n: 3, medianMs: 20, p90Ms: 30, meanMs: 20 });
  assert.equal(stats([1, 2, 3, 4]).medianMs, 3); // (2 + 3) / 2 rounded
  assert.equal(stats(Array.from({ length: 10 }, (_, i) => (i + 1) * 100)).p90Ms, 900);
});

test("critical path: every step when each waits for the one before; the longest branch with deps", () => {
  assert.deepEqual(criticalPath(["a", "b", "c"], { a: 1, b: 2, c: 3 }), ["a", "b", "c"]);
  // voice ‖ plan, then render: the slower branch is on the path
  const deps = { voice: ["script"], plan: ["script"], render: ["voice", "plan"] };
  assert.deepEqual(criticalPath(["script", "voice", "plan", "render"], { script: 30, voice: 40, plan: 90, render: 60 }, deps), ["script", "plan", "render"]);
});

test("timed sub-steps and AI calls are collected only inside a step, with their parent", async () => {
  noteLlm("outside", { ms: 5 });
  await timed("outside", () => 1);
  beginSubTimings();
  await timed("plan", async () => {
    await wait(5);
    noteLlm("planning e12's scenes", { ms: 3, model: "claude-haiku-4-5", tokensIn: 1000, tokensOut: 200, cachedTokens: 800 });
  });
  await assert.rejects(timed("render", async () => { throw new Error("boom"); }));
  const subs = endSubTimings();
  assert.deepEqual(subs.map((s) => [s.sub, s.in]), [["llm:planning eNN's scenes", "plan"], ["plan", undefined], ["render", undefined]]);
  assert.equal(subs[0]!.provider, "claude");
  assert.equal(subs[0]!.cachedTokens, 800);
  assert.ok(subs[1]!.ms >= 4);
  assert.deepEqual(endSubTimings(), []); // nothing collected after the step
});

test("Claude's token counts include cached and cache-written input", () => {
  assert.deepEqual(claudeTokens({ input_tokens: 10, output_tokens: 50, cache_read_input_tokens: 900, cache_creation_input_tokens: 100 }), { tokensIn: 1010, tokensOut: 50, cachedTokens: 900 });
  assert.deepEqual(claudeTokens(undefined), {});
});

test("the report: steps in pipeline order, sub-steps by time, share, tokens and cache, critical path", () => {
  const sub = (s: Partial<SubTiming> & { sub: string; ms: number }): SubTiming => ({ at: 0, ...s });
  const runs = [
    { date: "2026-12-20", timing: { script: { ms: 30_000 }, video: { ms: 100_000 } }, subTimings: { video: [sub({ sub: "voice", ms: 40_000 }), sub({ sub: "plan", ms: 50_000 }), sub({ sub: "llm:planning", in: "plan", ms: 45_000, model: "m", tokensIn: 1000, tokensOut: 100, cachedTokens: 500 })] } },
    { date: "2026-12-19", timing: { script: { ms: 50_000 }, video: { ms: 120_000 } }, subTimings: { video: [sub({ sub: "voice", ms: 60_000 }), sub({ sub: "plan", ms: 50_000 })] } },
    { date: "2026-12-18" }, // never timed: left out
  ];
  const rep = timingsReport(runs, ["research", "script", "video"]);
  assert.deepEqual(rep.runs, ["2026-12-20", "2026-12-19"]);
  assert.deepEqual(rep.steps.map((s) => [s.step, s.medianMs, s.sharePct, s.critical]), [["script", 40_000, 27, true], ["video", 110_000, 73, true]]);
  assert.deepEqual(rep.total, { n: 2, medianMs: 150_000, p90Ms: 170_000, meanMs: 150_000 });
  const video = rep.steps[1]!;
  assert.deepEqual(video.subs.map((s) => [s.sub, s.medianMs, s.n]), [["voice", 50_000, 2], ["plan", 50_000, 2], ["llm:planning", 45_000, 1]]);
  assert.deepEqual([video.subs[2]!.in, video.subs[2]!.tokensIn, video.subs[2]!.cacheHitPct, video.subs[2]!.model], ["plan", 1000, 50, "m"]);
  assert.deepEqual(rep.criticalPath, ["script", "video"]);
  const text = timingsText(rep);
  assert.match(text, /Total per video: median 150\.0 s/);
  assert.match(text, /★ video/);
  assert.match(text, /m · 1000→100 · cache 50%/);
  assert.match(timingsText(timingsReport([], [])), /No timed runs yet/);
});

test("the pipeline saves each step's sub-steps on the run", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-timings-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root);
  const agents = new Map([
    ["a", async () => { await timed("voice", () => wait(2)); }],
    ["b", async () => { noteLlm("writing", { ms: 7, model: "x" }); }],
  ]);
  await runPipeline(["a", "b"], "2026-12-20", { store, agents });
  const run = store.runState("2026-12-20");
  const subs = run.subTimings as Record<string, SubTiming[]>;
  assert.deepEqual(subs.a!.map((s) => s.sub), ["voice"]);
  assert.deepEqual(subs.b!.map((s) => [s.sub, s.ms, s.model]), [["llm:writing", 7, "x"]]);
  assert.ok(run.checkpoints && !((run.checkpoints as Record<string, { keys?: string[] }>).a?.keys ?? []).includes("subTimings")); // bookkeeping, not step output
});

// S41.8 (E41, issue #94): the speed and cost targets from features.yml.
test("targetMisses: a run over the time or cost target is reported; within both is clean", async () => {
  const { targetMisses } = await import("../src/lib/timings.ts");
  const run = (date: string, min: number, cost: number) => ({ date, timing: { render: { ms: min * 60000 } }, costUsd: cost });
  const slow = timingsReport([run("a", 7, 0.1), run("b", 6, 0.2)], ["render"]);
  const misses = targetMisses(slow, { targetMinutes: 5, maxCostUsd: 0.5 });
  assert.equal(misses.length, 1);
  assert.match(misses[0]!, /median total 6\.5 min is over the 5 min target/);
  const pricey = timingsReport([run("a", 2, 0.9), run("b", 2, 0.7), run("c", 2, 0.2)], ["render"]);
  assert.match(targetMisses(pricey, { targetMinutes: 5, maxCostUsd: 0.5 }).join(), /median cost \$0\.700 is over the \$0\.5 target/);
  assert.deepEqual(targetMisses(timingsReport([run("a", 2, 0.2)], ["render"]), { targetMinutes: 5, maxCostUsd: 0.5 }), []);
  assert.deepEqual(targetMisses(timingsReport([], ["render"]), { targetMinutes: 5, maxCostUsd: 0.5 }), []);
});

test("timingsReport: the cost median keeps cents (not rounded to whole dollars)", () => {
  const rep = timingsReport([{ date: "a", timing: { x: { ms: 1000 } }, costUsd: 0.04 }, { date: "b", timing: { x: { ms: 1000 } }, costUsd: 0.06 }], ["x"]);
  assert.equal(rep.cost.n, 2);
  assert.ok(Math.abs(rep.cost.medianUsd - 0.05) < 1e-9);
});
