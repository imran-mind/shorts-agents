import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { hasTopic, normalise, run, wordCount } from "../src/agents/hooks.ts";
import { createStore } from "../src/lib/store.ts";

test("normalise ignores case, punctuation and spacing", () => {
  assert.equal(normalise("  Your PHONE   is lying… to you!! "), "your phone is lying to you");
  assert.equal(normalise("Your phone is lying to you"), normalise("your phone, is LYING to you."));
});

test("wordCount counts words separated by any spacing", () => {
  assert.equal(wordCount("Your [everyday gadget] has been   lying"), 6);
});

test("hasTopic matches the same topic in other words, not a different one", () => {
  const map = [{ topic: "why phones get hot when charging", status: "made" as const, added: "2026-11-01" }];
  assert.equal(hasTopic(map, "Why your phone gets hot when charging"), true);
  assert.equal(hasTopic(map, "how GPS finds you"), false);
});

// ---------- The step (S40.1: no outliers, no AI call) ----------

test("hooks adds nothing to the bank and keeps an older run's hooks", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-hooks-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root, () => new Date(2026, 11, 20, 9));
  const state = store.runState("2026-12-20");
  state.outliers = [{ id: "a", url: "u", title: "Old outlier", channel: "c", views: 1, channelNormal: 1, multiple: 4 }];
  await run(state);
  assert.deepEqual([state.hooks, store.hookBank.get(), state.costUsd], [[], [], 0]);
  assert.match(state.log.at(-1) ?? "", /no other channels studied/);

  const older = store.runState("2026-12-20");
  older.hooks = [{ hook: "kept", type: "Myth", added: "2026-12-01" }];
  await run(older);
  assert.deepEqual(older.hooks, [{ hook: "kept", type: "Myth", added: "2026-12-01" }]);
});
