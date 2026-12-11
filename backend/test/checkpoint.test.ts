// E33 (issue #45): checkpoints, resume plans and retries.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { applyRetry, badFiles, changedKeys, classify, measure, resumePlan, stable, stepFiles, valueHashes } from "../src/lib/checkpoint.ts";
import { MAKING } from "../src/api/videos.ts";
import { createStore } from "../src/lib/store.ts";
import { runPipeline, type Agent } from "../src/pipeline.ts";
import { reusable } from "../src/agents/video.ts";

const tmp = (t: TestContext) => {
  const d = mkdtempSync(join(tmpdir(), "shorts-cp-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};

test("classify: timeouts, limits and outages may be retried; bad keys, policy and fact checks may not", () => {
  assert.equal(classify("request timed out after 120 s").kind, "retryable");
  assert.equal(classify("HTTP 429 Too Many Requests").kind, "retryable");
  assert.equal(classify("Claude is overloaded (529)").kind, "retryable");
  assert.equal(classify("fetch failed: ECONNRESET").kind, "retryable");
  assert.equal(classify("Add your Claude API key in Profile → Connections").kind, "permanent");
  assert.equal(classify("the request was blocked by the content policy").kind, "permanent");
  assert.equal(classify("the script failed the fact check twice").kind, "permanent");
  assert.equal(classify("You have used your 1 video a day").kind, "permanent");
  assert.match(classify("ETIMEDOUT").reason, /too long/);
});

test("stable JSON and changed keys: the same value hashes the same; only what a step wrote is its output", () => {
  assert.equal(stable({ b: 1, a: [2, { d: 1, c: 2 }] }), stable({ a: [2, { c: 2, d: 1 }], b: 1 }));
  const before = valueHashes({ date: "x", done: [], script: { lines: ["a"] } });
  const after = valueHashes({ date: "x", done: ["script"], log: ["n"], script: { lines: ["b"] }, words: 3 });
  assert.deepEqual(changedKeys(before, after), ["script", "words"]);
});

test("resume plan: from the failed step, reusing every finished one; from a chosen step; start over", () => {
  const run = { done: ["research", "hooks", "strategy", "script", "factcheck"], costs: [{ step: "safety", usd: 0.04 }], timing: { safety: { ms: 20_000 } } };
  const p = resumePlan(run, MAKING, { mode: "resume" });
  assert.equal(p.from, "safety");
  assert.deepEqual(p.reused, ["research", "hooks", "strategy", "script", "factcheck"]);
  assert.deepEqual(p.rerun, ["safety", "review", "style", "video", "framecheck", "cover"]);
  assert.equal(p.legacy, true); // no checkpoints yet: a video from before this epic
  assert.ok(p.estimateUsd >= 0.04);
  // A finished step whose files are missing: start there.
  assert.equal(resumePlan(run, MAKING, { mode: "resume", missing: ["strategy"] }).from, "strategy");
  assert.equal(resumePlan(run, MAKING, { mode: "from", step: "script" }).from, "script");
  const r = resumePlan(run, MAKING, { mode: "restart" });
  assert.deepEqual([r.from, r.reused.length], ["research", 0]);
});

test("applyRetry: the steps that run again leave done, their checkpoints are marked replaced, the retry is counted", () => {
  const run: Record<string, unknown> & { done: string[]; failed: string | null } = {
    done: ["research", "hooks", "strategy", "script"],
    failed: "factcheck",
    checkpoints: { script: { status: "ok", attempts: 1 } },
    script: { lines: ["x"] },
    videoParts: { voice: { key: "k" } },
    requestedTopic: "DNS",
  };
  applyRetry(run, resumePlan(run, MAKING, { mode: "from", step: "script" }), "from", "2026-12-11T10:00:00Z");
  assert.deepEqual([run.done, run.failed, run.retries], [["research", "hooks", "strategy"], null, 1]);
  assert.equal((run.checkpoints as Record<string, { replacedAt?: string }>).script?.replacedAt, "2026-12-11T10:00:00Z");
  assert.equal(run.videoParts, undefined); // a chosen redo makes the voice again
  applyRetry(run, resumePlan(run, MAKING, { mode: "restart" }), "restart", "t");
  assert.deepEqual([run.done, run.script, run.requestedTopic, run.retries], [[], undefined, "DNS", 2]);
});

test("files: measured with checksums; a missing or changed file is caught, a stored copy counts", async (t) => {
  const d = tmp(t);
  const a = join(d, "a.wav");
  writeFileSync(a, "one");
  const [ref] = await measure([a, join(d, "nope")]);
  assert.equal(ref?.size, 3);
  assert.deepEqual(await badFiles([ref!]), []);
  writeFileSync(a, "two!");
  assert.deepEqual(await badFiles([ref!]), [a]);
  rmSync(a);
  assert.deepEqual(await badFiles([ref!], () => true), []);
  assert.deepEqual(stepFiles({ episode: "e05" }, "video", { dataDir: d, videoDir: "/v" }).length, 3);
  assert.deepEqual(stepFiles({ transcript: { voice: "recordings/x/voice.wav" } }, "transcribe", { dataDir: d, videoDir: "/v" }), [join(d, "recordings/x/voice.wav")]);
});

test("reusable: a saved part is reused only with the same key and its files there", (t) => {
  const d = tmp(t);
  const f = join(d, "v.wav");
  writeFileSync(f, "x");
  assert.ok(reusable({ key: "k" }, "k", [f]));
  assert.equal(reusable({ key: "k" }, "other", [f]), null);
  assert.equal(reusable({ key: "k" }, "k", [join(d, "gone")]), null);
  assert.equal(reusable(undefined, "k", [f]), null);
});

test("pipeline: each step leaves a checkpoint; a retryable failure is tried once more; a permanent one is not", async (t) => {
  const root = tmp(t);
  const store = createStore(root);
  let flaky = 0;
  const agents = new Map<string, Agent>([
    ["a", async (run) => void (run.a = 1)],
    ["b", async (run) => {
      if (flaky++ === 0) throw new Error("HTTP 503 service unavailable");
      run.b = 2;
    }],
    ["c", async () => {
      throw new Error("Add your Claude API key in Profile → Connections");
    }],
  ]);
  const run = await runPipeline(["a", "b", "c"], "2026-12-11", { store, agents, retryDelayMs: 0 });
  process.exitCode = undefined;
  const cps = run.checkpoints as Record<string, { status: string; attempts: number; keys?: string[]; error?: { kind: string }; fingerprint: string }>;
  assert.deepEqual([cps.a?.status, cps.a?.keys], ["ok", ["a"]]);
  assert.deepEqual([cps.b?.status, cps.b?.attempts], ["ok", 2]);
  assert.deepEqual([cps.c?.status, cps.c?.attempts, cps.c?.error?.kind], ["failed", 1, "permanent"]);
  assert.notEqual(cps.a?.fingerprint, cps.b?.fingerprint);
  assert.deepEqual(run.done, ["a", "b"]);
});
