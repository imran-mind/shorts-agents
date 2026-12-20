// S41.3 (E41, issue #94): the pipeline as a graph.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { ancestorsOf, dependentsOf, nodesOf, readyNodes } from "../src/lib/nodes.ts";
import { runPipeline, type Agent } from "../src/pipeline.ts";
import { checkpointsOf } from "../src/lib/checkpoint.ts";
import { cfg, createStore } from "../src/lib/store.ts";

const PIPE = ["research", "hooks", "strategy", "script", "factcheck", "safety", "style", "video", "framecheck", "cover", "approval", "publish"];
const RECORD = ["transcribe", "video", "framecheck", "cover", "approval", "publish"];

test("nodes: each step needs the one before it, except style (at once), safety (the script) and video", () => {
  const n = Object.fromEntries(nodesOf(PIPE).map((x) => [x.id, x.needs]));
  assert.deepEqual(n.research, []);
  assert.deepEqual(n.style, []);
  assert.deepEqual(n.hooks, ["research"]);
  assert.deepEqual(n.factcheck, ["script"]);
  assert.deepEqual(n.safety, ["script"]);
  assert.deepEqual(n.video, ["factcheck", "safety", "style"]);
  assert.deepEqual(n.framecheck, ["video"]);
  // A recording has no fact check: its video needs the step before it.
  assert.deepEqual(Object.fromEntries(nodesOf(RECORD).map((x) => [x.id, x.needs])).video, ["transcribe"]);
  // The gadget pipe: research waits for the spec review.
  assert.deepEqual(nodesOf(["specs", "specreview", ...PIPE]).find((x) => x.id === "research")!.needs, ["specreview"]);
});

test("nodes: ready steps in order up to the free slots; ancestors and dependents", () => {
  const nodes = nodesOf(PIPE);
  assert.deepEqual(readyNodes(nodes, [], []), ["research", "style"]);
  assert.deepEqual(readyNodes(nodes, ["research", "hooks", "strategy", "script", "style"], []), ["factcheck", "safety"]);
  assert.deepEqual(readyNodes(nodes, ["research", "hooks", "strategy", "script", "style"], ["factcheck"]), ["safety"]);
  assert.deepEqual(readyNodes(nodes, [], [], 1), ["research"]);
  assert.deepEqual(readyNodes(nodes, ["research", "hooks", "strategy", "script", "factcheck", "style"], ["safety"]), []); // video waits for safety
  assert.deepEqual(readyNodes(nodesOf(["video", "framecheck"]), [], []), ["video"]); // a need outside the graph counts as done
  assert.deepEqual(ancestorsOf(nodes, "video"), ["research", "hooks", "strategy", "script", "factcheck", "safety", "style"]);
  assert.deepEqual(dependentsOf(nodes, "safety"), ["video", "framecheck", "cover", "approval", "publish"]);
});

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "shorts-nodes-"));
  t.after(() => {
    process.exitCode = undefined;
    rmSync(root, { recursive: true, force: true });
  });
  const store = { ...createStore(join(root, "data")), cfg };
  return { store, id: "2026-12-20" };
}

const tick = () => new Promise((r) => setTimeout(r, 5));

test("the pipeline runs independent steps at the same time, each with its own cost, keys and timing", async (t) => {
  const { store, id } = setup(t);
  const events: string[] = [];
  const slow = (name: string, write: (s: Record<string, unknown>) => void): Agent => async (state) => {
    events.push(`${name} start`);
    await tick();
    state.addCost(name === "a" ? 0.01 : 0.02, 5, name);
    write(state);
    events.push(`${name} end`);
  };
  const agents = new Map<string, Agent>([
    ["a", slow("a", (s) => (s.alpha = 1))],
    ["b", slow("b", (s) => (s.beta = 2))],
    ["c", async (state) => void (state.gamma = (state.alpha as number) + (state.beta as number))],
  ]);
  // b needs nothing (like style), c needs both.
  const { NEEDS } = await import("../src/lib/nodes.ts");
  const was = { ...NEEDS };
  Object.assign(NEEDS as Record<string, string[]>, { b: [], c: ["a", "b"] });
  t.after(() => {
    for (const k of ["b", "c"]) delete (NEEDS as Record<string, string[]>)[k];
    Object.assign(NEEDS as Record<string, string[]>, was);
  });
  const run = await runPipeline(["a", "b", "c"], id, { store, agents, retryDelayMs: 0 });
  assert.deepEqual(events.slice(0, 2), ["a start", "b start"]); // both started before either ended
  assert.equal(run.gamma, 3);
  assert.deepEqual([...run.done].sort(), ["a", "b", "c"]);
  const cps = checkpointsOf(run);
  assert.deepEqual([cps.a!.costUsd, cps.b!.costUsd], [0.01, 0.02]);
  assert.deepEqual([cps.a!.keys, cps.b!.keys, cps.c!.keys], [["alpha"], ["beta"], ["gamma"]]);
  assert.deepEqual(run.running, []);
  assert.equal(run.current, null);
});

test("a failure starts nothing new; the step running beside it finishes; resume goes on from the failed one", async (t) => {
  const { store, id } = setup(t);
  let fail = true;
  let safetyDone = 0;
  const agents = new Map<string, Agent>([
    ["script", async (s) => void (s.script = { title: "T", lines: ["a"] })],
    ["factcheck", async () => {
      if (fail) throw new Error("the script kept failing the fact check");
    }],
    ["safety", async () => {
      await tick();
      safetyDone++;
    }],
    ["style", async () => {}],
    ["video", async () => {}],
  ]);
  const pipe = ["script", "factcheck", "safety", "style", "video"];
  let run = await runPipeline(pipe, id, { store, agents, retryDelayMs: 0, maxParallel: 2 });
  assert.equal(run.failed, "factcheck");
  assert.equal(safetyDone, 1); // it was running beside the fact check and finished
  assert.equal(run.done.includes("video"), false);
  assert.equal(checkpointsOf(run).factcheck!.status, "failed");
  fail = false;
  run = await runPipeline(pipe, id, { store, agents, retryDelayMs: 0 });
  assert.equal(run.failed, null);
  assert.equal(safetyDone, 1); // not made again
  assert.equal(run.done.includes("video"), true);
});

test("the safety check is made again when the fact check rewrote the script it read", async (t) => {
  const { store, id } = setup(t);
  let checked: string[] = [];
  const agents = new Map<string, Agent>([
    ["script", async (s) => void (s.script = { title: "T", lines: ["old line"] })],
    ["factcheck", async (s) => {
      await tick(); // the safety check reads the script first
      s.script = { title: "T", lines: ["new line"] };
    }],
    ["safety", async (s) => void checked.push((s.script as { lines: string[] }).lines[0]!)],
    ["style", async () => {}],
    ["video", async (s) => void (s.videoSaw = checked.at(-1))],
  ]);
  const run = await runPipeline(["script", "factcheck", "safety", "style", "video"], id, { store, agents, retryDelayMs: 0 });
  assert.deepEqual(checked, ["old line", "new line"]);
  assert.equal(run.videoSaw, "new line"); // the video waited for the new verdict
  assert.match(run.log.join("\n"), /safety: what it checked changed since; doing it again/);
  checked = [];
  await runPipeline(["script", "factcheck", "safety", "style", "video"], id, { store, agents, retryDelayMs: 0 });
  assert.deepEqual(checked, []); // done and unchanged: nothing redone
});

test("maxParallel 1 runs the steps one by one in pipeline order", async (t) => {
  const { store, id } = setup(t);
  const order: string[] = [];
  const agent = (n: string): Agent => async () => {
    order.push(n);
    await tick();
  };
  const pipe = ["research", "hooks", "strategy", "script", "factcheck", "safety", "style"];
  await runPipeline(pipe, id, { store, agents: new Map(pipe.map((n) => [n, agent(n)])), maxParallel: 1 });
  assert.deepEqual(order, pipe);
});
