// E42 (issue #112): the fact check of a pasted script reports its flags and never rewrites the creator's lines.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { run } from "../src/agents/factcheck.ts";
import type { ask } from "../src/lib/llm.ts";
import { cfg, createStore } from "../src/lib/store.ts";

const LINES = Array.from({ length: 6 }, (_, i) => `Line ${i} says a claim about servers.`);
const flagged = { pass: false, rounds: 1, flags: [{ line: 2, claim: "c", problem: "wrong number.", fix: "fixed", severity: "major" }], sources: [] };

test("own script: a major flag is reported, the lines stay, and the run goes on", async () => {
  const dir = mkdtempSync(join(tmpdir(), "own-fc-"));
  try {
    const store = createStore(dir);
    const state = store.runState("2026-12-20");
    state.ownScript = { text: LINES.join(" "), language: "english" };
    state.script = { slug: "s", title: "t", lines: LINES };
    let calls = 0;
    const fakeAsk = (async () => {
      calls++;
      return { data: flagged, usage: { usd: 0, ms: 0 } };
    }) as unknown as typeof ask;
    await run(state, { store: { cfg: () => cfg() }, ask: fakeAsk });
    assert.equal(calls, 1, "no rewrite call");
    assert.deepEqual((state.script as { lines: string[] }).lines, LINES, "the creator's words are unchanged");
    assert.equal((state.factcheck as { pass: boolean }).pass, true, "video can run");
    assert.equal((state.factcheck as { reported: boolean }).reported, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
