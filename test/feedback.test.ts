import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { checkRemix, followUp, type FeedbackDeps } from "../src/agents/feedback.ts";
import type { Remix } from "../src/lib/schemas.ts";
import { createStore, ROOT } from "../src/lib/store.ts";
import type { Telegram } from "../src/lib/telegram.ts";

const VERDICT = { day: 3, views: 7000, median: 2000, multiple: 3.5, basis: "x", at: "x" };

function setup(t: TestContext, answers: unknown[]) {
  const root = mkdtempSync(join(tmpdir(), "shorts-feedback-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  cpSync(join(ROOT, "prompts"), join(root, "prompts"), { recursive: true });
  const store = createStore(root, () => new Date("2026-12-07T09:00:00Z"));
  const run = store.runState("2026-12-04");
  Object.assign(run, { episode: "e05", topic: { topic: "jwt decode vs verify", twist: "decode never checks the signature" } });
  run.save();
  store.hookBank.set([{ hook: "Your login is lying to you. Why?", type: "Myth", added: "x" }]);
  const prompts: string[] = [];
  const sent: string[] = [];
  const deps: FeedbackDeps = {
    store,
    ask: (async (p: string, schema: { parse(v: unknown): unknown }) => (prompts.push(p), { data: schema.parse(answers.shift()), usage: { usd: 0.02, ms: 5 } })) as unknown as FeedbackDeps["ask"],
    tg: () => ({ configured: () => true, notify: async (m: string) => (sent.push(m), 1) }) as unknown as Telegram,
  };
  return { store, deps, prompts, sent };
}

const GOOD: Remix = {
  hooks: [
    { hook: "I gave myself admin by editing one word in a token. Should that work?", type: "Story" },
    { hook: "A green login test does not mean your auth works.", type: "Myth" },
    { hook: "Can your server tell a real token from one I typed by hand?", type: "Question" },
  ],
};

test("checkRemix: types differ, full lines, short, no repeats", () => {
  const bank = [{ hook: "Your login is lying to you. Why?", type: "Myth", added: "x" }];
  assert.deepEqual(checkRemix(GOOD.hooks, "hit line", bank), []);
  const bad = [
    { hook: "Your [thing] is lying. Why?", type: "Myth" as const },
    { hook: "your login is lying to you why", type: "Myth" as const },
    { hook: Array(20).fill("word").join(" "), type: "List" as const },
  ];
  assert.deepEqual(checkRemix(bad, undefined, bank), [
    "the 3 hooks must have 3 different types",
    "hook 1 still has a [slot]: write the full line",
    "hook 2 repeats a hook we already have",
    "hook 3 has 20 words (max 18)",
  ]);
});

test("a hit: retry on broken hooks, then 3 hooks in the bank, a remix topic, one message, once", async (t) => {
  const broken = { hooks: [GOOD.hooks[0], { ...GOOD.hooks[1], type: "Story" }, GOOD.hooks[2]] };
  const s = setup(t, [broken, GOOD]);
  s.store.posted.set([{ episode: "e05", title: "Decode is not verify", youtubeId: "vid05aaaaaa", topic: "jwt decode vs verify", hook: "Your auth passes every test. Spot the hole?", hookType: "Question", verdict: { kind: "hit", ...VERDICT } }]);
  const lines = await followUp(s.deps);
  assert.equal(s.prompts.length, 2);
  assert.match(s.prompts[0] ?? "", /decode never checks the signature/);
  assert.match(s.prompts[1] ?? "", /- the 3 hooks must have 3 different types/);
  const added = s.store.hookBank.get().filter((h) => h.source === "OUR HIT");
  assert.deepEqual(added.map((h) => [h.type, h.sourceId, h.topic, h.multiple]), [["Story", "vid05aaaaaa", "jwt decode vs verify", 3.5], ["Myth", "vid05aaaaaa", "jwt decode vs verify", 3.5], ["Question", "vid05aaaaaa", "jwt decode vs verify", 3.5]]);
  assert.deepEqual(s.store.contentMap.get().map((c) => [c.topic, c.status, c.proof]), [["jwt decode vs verify", "remix", "our hit e05: 3.5× my normal at day 3"]]);
  assert.match(s.sent[0] ?? "", /^Day-3 results: e05 is a hit\n3\.5× your normal views\. I queued a remake with 3 new hooks:/);
  assert.match(lines[0] ?? "", /e05 is a hit/);
  assert.equal(s.store.runState("2026-12-04").costUsd, 0.04); // both calls logged on the episode's run
  assert.deepEqual(await followUp(s.deps), []); // once
});

test("a normal video gets a short message; failures are retried next time", async (t) => {
  const s = setup(t, [{ hooks: [] }]);
  s.store.posted.set([
    { episode: "e06", title: "A", verdict: { kind: "normal", ...VERDICT, multiple: 1.2 } },
    { episode: "e07", title: "B", verdict: { kind: "hit", ...VERDICT } },
  ]);
  const lines = await followUp(s.deps);
  assert.deepEqual(s.sent, ["Day-3 results: e06 did normal (1.2× your normal views)."]);
  assert.match(lines[1] ?? "", /e07: [\s\S]*\(will retry\)/);
  assert.deepEqual(s.store.posted.get().map((p) => p.followedUp), [true, undefined]);
});
