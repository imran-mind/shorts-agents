import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { ClaudeError } from "../src/lib/llm.ts";
import { createStore } from "../src/lib/store.ts";
import { runPipeline, runStep, type Agent } from "../src/pipeline.ts";

const ID = "2026-11-28";

/** Agents a, b, c that record their calls; `fail` makes one of them throw. */
function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "shorts-pipeline-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root);
  const calls: string[] = [];
  const notices: string[] = [];
  const fail = new Map<string, Error>();
  const agent = (name: string): Agent => async (run) => {
    calls.push(name);
    assert.equal(store.runState(ID).current, name); // saved before the step starts
    const error = fail.get(name);
    if (error) throw error;
    run[name] = `${name} output`;
  };
  const agents = new Map(["a", "b", "c"].map((n) => [n, agent(n)]));
  const deps = { store, agents, notify: async (text: string) => void notices.push(text) };
  const lock = join(store.dataDir, "run.lock");
  return { store, deps, agents, calls, notices, fail, lock };
}

/** A failing step sets exit code 1; check it, then reset it so the test run itself can pass. */
function takeExitCode() {
  const code = process.exitCode;
  process.exitCode = undefined;
  return code;
}

test("runs steps in order, saves outputs, and a second run does nothing", async (t) => {
  const s = setup(t);
  await runPipeline(["a", "b"], ID, s.deps);
  await runPipeline(["a", "b"], ID, s.deps);
  assert.deepEqual(s.calls, ["a", "b"]);
  const saved = s.store.runState(ID);
  assert.deepEqual([saved.done, saved.current, saved.failed, saved.b], [["a", "b"], null, null, "b output"]);
  assert.equal(existsSync(s.lock), false);
});

test("a failure stops, is recorded and notified; the next run resumes there", async (t) => {
  const s = setup(t);
  s.fail.set("b", new ClaudeError("no luck", { usd: 0.5, ms: 10 }));
  await runPipeline(["a", "b", "c"], ID, s.deps);
  assert.equal(takeExitCode(), 1);
  assert.deepEqual(s.calls, ["a", "b"]);
  const saved = s.store.runState(ID);
  assert.deepEqual([saved.done, saved.current, saved.failed, saved.costUsd], [["a"], null, "b", 0.5]);
  assert.match(saved.log.at(-1) ?? "", /b FAILED: no luck$/);
  assert.equal(s.notices.length, 1);
  assert.match(s.notices[0] ?? "", /^Shorts Agent stopped at "b" \(run .+\):\nno luck\nThen resume with: npx tsx src\/cli\.ts run\nOr redo only this step: npx tsx src\/cli\.ts step b$/);
  assert.equal(existsSync(s.lock), false);

  s.fail.clear();
  await runPipeline(["a", "b", "c"], ID, s.deps);
  assert.deepEqual(s.calls, ["a", "b", "b", "c"]);
  assert.equal(s.store.runState(ID).failed, null);
  assert.equal(takeExitCode(), undefined);
});

test("a failing notification doesn't hide the step's failure", async (t) => {
  const s = setup(t);
  s.fail.set("a", new Error("real problem"));
  await runPipeline(["a"], ID, { ...s.deps, notify: () => Promise.reject(new Error("offline")) });
  assert.equal(takeExitCode(), 1);
  const log = s.store.runState(ID).log.join("\n");
  assert.match(log, /a FAILED: real problem/);
  assert.match(log, /notification failed: offline/);
});

test("a step with no agent yet fails with a clear message", async (t) => {
  const s = setup(t);
  await runPipeline(["zzz"], ID, s.deps);
  assert.equal(takeExitCode(), 1);
  assert.match(s.store.runState(ID).log[0] ?? "", /"zzz" agent isn't built yet/);
});

test("runStep re-runs a done step; if it fails, it's no longer done", async (t) => {
  const s = setup(t);
  await runPipeline(["a", "b"], ID, s.deps);
  await runStep("a", ID, s.deps);
  assert.deepEqual(s.calls, ["a", "b", "a"]);
  assert.deepEqual(s.store.runState(ID).done.toSorted(), ["a", "b"]);

  s.fail.set("a", new Error("x"));
  await runStep("a", ID, s.deps);
  assert.equal(takeExitCode(), 1);
  assert.deepEqual(s.store.runState(ID).done, ["b"]);
});

test("the lock blocks a second run while one is in progress", async (t) => {
  const s = setup(t);
  let finish = () => {};
  s.agents.set("slow", () => new Promise<void>((resolve) => (finish = resolve)));
  const first = runPipeline(["slow"], ID, s.deps);
  await assert.rejects(runPipeline(["a"], ID, s.deps), /Another run is in progress/);
  await assert.rejects(runStep("a", ID, s.deps), /Another run is in progress/);
  assert.equal(existsSync(s.lock), true); // the refused runs didn't remove it
  finish();
  await first;
  assert.deepEqual(s.calls, []);
  await runPipeline(["a"], ID, s.deps);
  assert.deepEqual(s.calls, ["a"]);
});

test("a lock is cleared when older than 2 hours or when its process is gone", async (t) => {
  const s = setup(t);
  mkdirSync(s.store.dataDir, { recursive: true });
  const age = (minutes: number) => {
    const at = new Date(Date.now() - minutes * 60_000);
    utimesSync(s.lock, at, at);
  };
  writeFileSync(s.lock, String(process.pid)); // a live process
  age(119);
  await assert.rejects(runPipeline(["a"], ID, s.deps), /Another run/);
  age(121);
  await runPipeline(["a"], ID, s.deps);

  writeFileSync(s.lock, String(spawnSync(process.execPath, ["-e", ""]).pid)); // already exited
  await runPipeline(["b"], ID, s.deps);
  assert.deepEqual(s.calls, ["a", "b"]);
});

test("a paused step stops the run without failing it, and the next run retries it", async (t) => {
  const { Paused, runPipeline } = await import("../src/pipeline.ts");
  const { createStore } = await import("../src/lib/store.ts");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = mkdtempSync(join(tmpdir(), "shorts-pause-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root);
  let approved = false;
  const ran: string[] = [];
  const agents = new Map([
    ["a", async () => void ran.push("a")],
    ["wait", async () => { if (!approved) throw new Paused("waiting for approval"); }],
    ["b", async () => void ran.push("b")],
  ]);
  const before = process.exitCode;
  const run1 = await runPipeline(["a", "wait", "b"], "2026-12-05", { store, agents, notify: async () => assert.fail("no notification for a pause") });
  assert.deepEqual([run1.done, run1.failed, run1.current, ran], [["a"], null, null, ["a"]]);
  assert.match(run1.log.at(-1) ?? "", /wait: waiting: waiting for approval/);
  assert.equal(process.exitCode, before);
  approved = true;
  const run2 = await runPipeline(["a", "wait", "b"], "2026-12-05", { store, agents });
  assert.deepEqual([run2.done, ran], [["a", "wait", "b"], ["a", "b"]]);
});

/** E41 S41.2: factcheck and safety, each waiting for the other to have started (one after the other would hang). */
function groupSetup(t: TestContext, opts: { rewrite?: boolean; failSafety?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), "shorts-pipeline-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root);
  const calls: string[] = [];
  let started = 0;
  let both!: () => void;
  const bothStarted = new Promise<void>((r) => (both = r));
  const start = async () => (++started === 2 && both(), bothStarted);
  const agents = new Map<string, Agent>([
    ["script", async (run) => void (calls.push("script"), (run.script = { lines: ["x"] }))],
    ["factcheck", async (run) => {
      calls.push("factcheck");
      await start();
      run.factcheck = { pass: true, rewrites: opts.rewrite ? [{ line: 0 }] : [] };
      run.addCost(0.02, 5, "factcheck");
    }],
    ["safety", async (run) => {
      calls.push("safety");
      if (calls.filter((c) => c === "safety").length === 1) await start();
      if (opts.failSafety) throw new Error("safety broke");
      run.safety = { verdict: "safe", lines: (run.script as { lines: string[] }).lines };
      run.addCost(0.01, 5, "safety");
    }],
    ["style", async (run) => void (calls.push("style"), (run.style = "neon"))],
  ]);
  return { store, deps: { store, agents, retryDelayMs: 1 }, calls };
}
const GROUP_PIPE = ["script", "factcheck", "safety", "style"];

test("E41 S41.2: factcheck ‖ safety run side by side, are marked in order, and keep their own checkpoints", async (t) => {
  const s = groupSetup(t);
  await runPipeline(GROUP_PIPE, ID, s.deps);
  assert.deepEqual(s.calls, ["script", "factcheck", "safety", "style"]);
  const run = s.store.runState(ID);
  assert.deepEqual([run.done, run.current, run.failed], [GROUP_PIPE, null, null]);
  const cps = run.checkpoints as Record<string, { keys: string[]; costUsd: number }>;
  assert.deepEqual(cps.factcheck!.keys, ["factcheck"]);
  assert.deepEqual(cps.safety!.keys, ["safety"]);
  assert.deepEqual([cps.factcheck!.costUsd, cps.safety!.costUsd], [0.02, 0.01]);
});

test("E41 S41.2: a fact-check rewrite runs safety once more on the final words", async (t) => {
  const s = groupSetup(t, { rewrite: true });
  await runPipeline(GROUP_PIPE, ID, s.deps);
  assert.deepEqual(s.calls, ["script", "factcheck", "safety", "safety", "style"]);
  assert.deepEqual(s.store.runState(ID).done, GROUP_PIPE);
});

test("E41 S41.2: a failure in the group stops the run; the step beside it stays done", async (t) => {
  const s = groupSetup(t, { failSafety: true });
  await runPipeline(GROUP_PIPE, ID, s.deps);
  assert.equal(takeExitCode(), 1);
  const run = s.store.runState(ID);
  assert.deepEqual([run.done, run.failed], [["script", "factcheck"], "safety"]);
  assert.equal(s.calls.includes("style"), false);
});
