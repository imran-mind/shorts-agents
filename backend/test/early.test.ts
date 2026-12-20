// S41.2 (issue #94): work started beside a slower step and picked up by the step that needs it.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { clearEarly, earlyKey, hasEarly, settleEarly, startEarly, takeEarly } from "../src/lib/early.ts";
import { ClaudeError } from "../src/lib/llm.ts";
import { promptCacheKey, openaiBody } from "../src/lib/openai.ts";
import { runPipeline, runStep, type Agent } from "../src/pipeline.ts";
import { createStore } from "../src/lib/store.ts";

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "shorts-early-"));
  t.after(() => {
    clearEarly();
    rmSync(root, { recursive: true, force: true });
  });
  const store = createStore(join(root, "data"));
  return { store, run: store.runState("2026-12-20") };
}

test("early work with the same key is used, and its cost is recorded on the step that uses it", async (t) => {
  const { run } = setup(t);
  startEarly(run.date, "safety check", "safety", earlyKey({ a: 1 }), async (addCost) => {
    addCost(0.01, 50, { model: "haiku" });
    return { ok: "yes" };
  });
  assert.equal(hasEarly(run.date, "safety check"), true);
  assert.deepEqual(await takeEarly(run, "safety check", earlyKey({ a: 1 }), "safety"), { ok: "yes" });
  assert.equal(hasEarly(run.date, "safety check"), false);
  assert.deepEqual(run.costs.map((c) => [c.step, c.usd]), [["safety", 0.01]]);
  assert.equal(await takeEarly(run, "safety check", earlyKey({ a: 1 }), "safety"), undefined); // taken once
});

test("early work for other inputs is paid for but not used; a failed one is not used either", async (t) => {
  const { run } = setup(t);
  startEarly(run.date, "safety check", "safety", earlyKey({ lines: ["old"] }), async (addCost) => {
    addCost(0.02, 10);
    return 1;
  });
  assert.equal(await takeEarly(run, "safety check", earlyKey({ lines: ["new"] }), "safety"), undefined);
  assert.match(run.log.join("\n"), /the early safety check no longer matches what it was made from/);
  startEarly(run.date, "title and caption", "cover", "k", async () => {
    throw new ClaudeError("overloaded", { usd: 0.005, ms: 9 });
  });
  assert.equal(await takeEarly(run, "title and caption", "k", "cover"), undefined);
  assert.match(run.log.join("\n"), /early title and caption failed \(overloaded\)/);
  assert.deepEqual(run.costs.map((c) => [c.step, c.usd]), [["safety", 0.02], ["cover", 0.005]]);
});

test("the pipeline starts early work beside a step, and a run that stops first still records its cost", async (t) => {
  const { store, run } = setup(t);
  const order: string[] = [];
  const agents = new Map<string, Agent>([
    ["factcheck", async () => {
      order.push("factcheck");
    }],
    ["safety", async (state) => {
      order.push(`safety used ${await takeEarly(state, "safety check", "k", "safety")}`);
    }],
    ["framecheck", async () => {
      throw new Error("render failed");
    }],
  ]);
  const early = (r: typeof run, step: string) => {
    if (step === "factcheck") startEarly(r.date, "safety check", "safety", "k", async () => "early");
    if (step === "safety") startEarly(r.date, "title and caption", "cover", "m", async (add) => (add(0.03, 5), "meta"));
  };
  const done = await runPipeline(["factcheck", "safety", "framecheck", "cover"], run.date, { store, agents, early, retryDelayMs: 0 });
  assert.deepEqual(order, ["factcheck", "safety used early"]);
  process.exitCode = 0; // the failed step set it
  assert.equal(done.failed, "framecheck");
  assert.deepEqual(done.costs.map((c) => [c.step, c.usd]), [["cover", 0.03]]);
  assert.match(done.log.join("\n"), /cover: an early title and caption was not used/);
});

test("one step run alone starts nothing early", async (t) => {
  const { store, run } = setup(t);
  let started = 0;
  const agents = new Map<string, Agent>([["factcheck", async () => {}]]);
  await runStep("factcheck", run.date, { store, agents, early: () => void started++ });
  assert.equal(started, 0);
});

test("OpenAI (S41.2): calls of one kind share a prompt cache key, a hash with no prompt text in it", () => {
  const body = openaiBody({ prompt: "the user's script", system: "You write JSON.", jsonSchema: {}, model: "gpt-5-mini", web: false });
  assert.equal(body.prompt_cache_key, promptCacheKey("gpt-5-mini", "You write JSON."));
  assert.match(String(body.prompt_cache_key), /^shorts-[0-9a-f]{16}$/);
  assert.notEqual(promptCacheKey("gpt-5-mini", "other"), body.prompt_cache_key);
});
