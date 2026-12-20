// S41.7 (E41, issue #94): three hook candidates from the brief, scored, the best one used by the script.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { bestHook, hookForScript, hookTotal, run as hooks } from "../src/agents/hooks.ts";
import { cleanBrief } from "../src/lib/brief.ts";
import { createStore, ROOT } from "../src/lib/store.ts";
import { briefRaw } from "./helpers/brief.ts";

const NOW = new Date(Date.UTC(2026, 11, 20));

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "shorts-scored-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  return createStore(root, () => new Date(2026, 11, 20, 9));
}

test("bestHook: the highest total wins; a tie goes to the earlier one", () => {
  assert.equal(bestHook([20, 27, 25]), 1);
  assert.equal(bestHook([24, 24, 10]), 0);
  assert.equal(hookTotal({ curiosity: 9, clarity: 8, opening: 7 }), 24);
});

test("hooks: three candidates are written, scored, and the best one is the script's hook", async (t) => {
  const store = setup(t);
  const state = store.runState("2026-12-20");
  state.research = cleanBrief(briefRaw(), { mode: "topic", now: NOW, freshDays: 365 });
  const calls: string[] = [];
  const ask = (async (text: string) => {
    calls.push(text.includes("Hooks, in order") ? "score" : "write");
    if (text.includes("Hooks, in order")) return { data: { scores: [{ curiosity: 5, clarity: 6, opening: 5 }, { curiosity: 9, clarity: 8, opening: 8 }, { curiosity: 7, clarity: 7, opening: 6 }] }, usage: { usd: 0.001, ms: 3 } };
    return { data: { hooks: [{ hook: "Your DNS lies for five minutes.", type: "Myth" }, { hook: "Resolvers keep answers for the TTL: why does that matter?", type: "Question" }, { hook: "One number decides how stale your DNS is.", type: "Surprising number" }] }, usage: { usd: 0.002, ms: 4 } };
  }) as never;
  await hooks(state, { store, ask });
  assert.deepEqual(calls, ["write", "score"]);
  const pick = state.hookPick as unknown as { type: string; total: number };
  const hookList = state.hooks as unknown as unknown[];
  assert.equal(pick.type, "Question");
  assert.equal(pick.total, 25);
  assert.equal(hookList.length, 3);
  assert.deepEqual(hookForScript(state), { hook: "Resolvers keep answers for the TTL: why does that matter?", type: "Question" });
  assert.match(state.log.at(-1) ?? "", /picked "Question" \(25\/30/);
  assert.equal(store.hookBank.get().length, 0);
});

test("hooks: no brief, or a failed call, leaves the script on the bank", async (t) => {
  const store = setup(t);
  const plain = store.runState("2026-12-20");
  await hooks(plain, { store, ask: (async () => { throw new Error("should not be called"); }) as never });
  assert.equal(hookForScript(plain), null);

  const failing = store.runState("2026-12-21");
  failing.research = cleanBrief(briefRaw(), { mode: "topic", now: NOW, freshDays: 365 });
  await hooks(failing, { store, ask: (async () => { throw new Error("offline"); }) as never });
  assert.equal(hookForScript(failing), null);
  assert.match(failing.log.join("\n"), /hooks: not scored \(offline\)/);
});
