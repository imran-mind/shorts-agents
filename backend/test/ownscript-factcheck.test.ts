// E42 (issue #112): the fact check of a pasted script. Phase 1: reports and never rewrites. Phase 2 (S42.3): waits for
// the creator's decisions on flagged claims, then applies them without a second web check.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { run } from "../src/agents/factcheck.ts";
import type { ask } from "../src/lib/llm.ts";
import { cfg, createStore, type Run } from "../src/lib/store.ts";
import { Paused } from "../src/pipeline.ts";

const LINES = Array.from({ length: 6 }, (_, i) => `Line ${i} says a claim about servers.`);
const flagged = { pass: false, rounds: 1, flags: [{ line: 2, claim: "c", problem: "wrong number.", fix: "fixed", severity: "major" }], sources: [] };

function setup(pause: boolean | undefined, data: unknown = flagged) {
  const dir = mkdtempSync(join(tmpdir(), "own-fc-"));
  const store = createStore(dir);
  const state = store.runState("2026-12-20");
  state.ownScript = { text: LINES.join(" "), language: "english", ...(pause === undefined ? {} : { pauseForReview: pause }) };
  state.script = { slug: "s", title: "t", lines: LINES };
  let calls = 0;
  const fakeAsk = (async () => {
    calls++;
    return { data, usage: { usd: 0, ms: 0 } };
  }) as unknown as typeof ask;
  const deps = { store: { cfg: () => cfg() }, ask: fakeAsk };
  return { dir, state, deps, calls: () => calls };
}

test("pause off: a major flag is reported, the lines stay, and the run goes on", async () => {
  const { dir, state, deps, calls } = setup(false);
  try {
    await run(state as Run, deps);
    assert.equal(calls(), 1, "no rewrite call");
    assert.deepEqual((state.script as { lines: string[] }).lines, LINES, "the creator's words are unchanged");
    assert.equal((state.factcheck as { pass: boolean }).pass, true, "video can run");
    assert.equal((state.factcheck as { reported: boolean }).reported, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pause on (default): flagged claims wait for the creator, and nothing is changed", async () => {
  const { dir, state, deps } = setup(undefined);
  try {
    await assert.rejects(run(state as Run, deps), Paused);
    assert.equal((state.factReview as { status: string }).status, "waiting");
    assert.deepEqual((state.script as { lines: string[] }).lines, LINES);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pause on, no flags: no wait", async () => {
  const { dir, state, deps } = setup(true, { pass: true, rounds: 1, flags: [], sources: [] });
  try {
    await run(state as Run, deps);
    assert.equal(state.factReview, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("decided: the creator's choices are applied with no web check again", async () => {
  const { dir, state, deps, calls } = setup(true);
  try {
    await assert.rejects(run(state as Run, deps), Paused);
    state.factReview = { status: "decided", decisions: [{ line: 2, choice: "fix" }] };
    await run(state as Run, deps);
    assert.equal(calls(), 1, "only the first check asked the AI");
    assert.equal((state.script as { lines: string[] }).lines[2], "fixed");
    assert.equal((state.factReview as { status: string }).status, "applied");
    assert.equal((state.factcheck as { pass: boolean }).pass, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
