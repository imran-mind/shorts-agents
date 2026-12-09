import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { hasTopic, isCopy, normalise, run, vetHooks, wordCount, type HooksDeps } from "../src/agents/hooks.ts";
import type { ask } from "../src/lib/llm.ts";
import type { Hooks, Outlier } from "../src/lib/schemas.ts";
import { cfg, createStore } from "../src/lib/store.ts";

const outlier = (id: string, title: string, multiple = 4): Outlier => ({
  id, url: `https://www.youtube.com/shorts/${id}`, title, channel: `Ch ${id}`, views: multiple * 1000, channelNormal: 1000, multiple,
});
type Hook = Hooks["hooks"][number];
const hook = (sourceId: string, text: string, topic = "why phones get hot"): Hook => ({
  hook: text, type: "Myth", sourceId, sourceTitle: "x", topic,
});

test("normalise ignores case, punctuation and spacing", () => {
  assert.equal(normalise("  Your PHONE   is lying… to you!! "), "your phone is lying to you");
  assert.equal(normalise("Your phone is lying to you"), normalise("your phone, is LYING to you."));
});

test("wordCount counts words separated by any spacing", () => {
  assert.equal(wordCount("Your [everyday gadget] has been   lying"), 6);
});

test("isCopy spots a hook that reuses the original title's words", () => {
  const title = "Why your phone gets hot when charging overnight";
  assert.equal(isCopy("Why your phone gets hot when charging", title), true);
  assert.equal(isCopy("Your [gadget] is secretly cooking itself every night", title), false);
  assert.equal(isCopy("Phone hot?", title), false); // too short to judge
});

test("vetHooks keeps good hooks and explains every drop", () => {
  const os = [outlier("a", "Why your phone gets hot when charging overnight")];
  const bank = [{ hook: "Your [gadget] is lying to you.", type: "Myth", added: "2026-11-01" }];
  const { accepted, rejected } = vetHooks(
    [
      hook("a", "Your [everyday gadget] is secretly cooking itself every night."),
      hook("a", "your gadget is LYING to you"), // already in the bank
      hook("a", "Your [everyday gadget] is secretly cooking itself every night!"), // repeats the first
      hook("zzz", "A hook from an outlier that doesn't exist."),
      hook("a", "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen"),
      hook("a", "Why your phone gets hot when charging overnight"),
    ],
    os,
    bank,
  );
  assert.deepEqual(accepted.map((h) => [h.hook, h.source.id]), [["Your [everyday gadget] is secretly cooking itself every night.", "a"]]);
  assert.deepEqual(rejected.map((r) => r.why), ["duplicate", "duplicate", "unknown source", "18 words", "too close to the original title"]);
});

test("hasTopic matches the same topic in other words, not a different one", () => {
  const map = [{ topic: "why phones get hot when charging", status: "made" as const, added: "2026-11-01" }];
  assert.equal(hasTopic(map, "Why your phone gets hot when charging"), true);
  assert.equal(hasTopic(map, "how GPS finds you"), false);
});

// ---------- The step, with a fake Claude ----------

function setup(t: TestContext, answer: Hook[]) {
  const root = mkdtempSync(join(tmpdir(), "shorts-hooks-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root, () => new Date(2026, 10, 28, 9));
  const prompts: { text: string; model?: string }[] = [];
  const fakeAsk = (async (text: string, schema: { parse(v: unknown): unknown }, opts?: { model?: string }) => {
    prompts.push({ text, model: opts?.model });
    return { data: schema.parse({ hooks: answer }), usage: { usd: 0.03, ms: 700 } };
  }) as typeof ask;
  const deps: HooksDeps = { store: { ...store, cfg }, ask: fakeAsk };
  return { store, deps, prompts };
}

const OUTLIERS = [
  outlier("a", "Why your phone gets hot when charging overnight", 7),
  outlier("b", "I tested 5 GPS apps in a tunnel", 3.5),
];
const ANSWER = [
  hook("a", "Your [everyday gadget] is secretly cooking itself every night.", "why phones heat up while charging"),
  { ...hook("b", "I lost signal in a tunnel, and my map kept going.", "how GPS works without signal"), type: "Story" as const },
  hook("b", "Nobody tells you what your [app] does in a tunnel.", "how GPS works without signal"),
];

test("hooks adds new hooks with views, multiple and date, and proven topics with proof", async (t) => {
  const s = setup(t, ANSWER);
  s.store.hookBank.set([{ hook: "Old hook one", type: "List", added: "2026-11-01" }]);
  s.store.contentMap.set([{ topic: "how GPS works without any signal", status: "made", added: "2026-11-01" }]);
  const state = s.store.runState("2026-11-28");
  state.outliers = OUTLIERS;
  await run(state, s.deps);

  const sent = s.prompts[0];
  assert.equal(sent?.model, "haiku"); // E21: the cheapest writer is the default
  assert.match(sent?.text ?? "", /^a \| Ch a \| 7000 \| 7× \| Why your phone gets hot when charging overnight$/m);
  assert.match(sent?.text ?? "", /^- \(List\) Old hook one$/m);
  assert.doesNotMatch(sent?.text ?? "", /\{\{/);

  const bank = s.store.hookBank.get();
  assert.equal(bank.length, 4);
  assert.deepEqual(bank[1], {
    hook: "Your [everyday gadget] is secretly cooking itself every night.", type: "Myth",
    source: "Ch a: Why your phone gets hot when charging overnight", sourceId: "a",
    topic: "why phones heat up while charging", views: 7000, multiple: 7, added: "2026-11-28",
  });

  const map = s.store.contentMap.get();
  assert.deepEqual(map.map((m) => [m.topic, m.status]), [
    ["how GPS works without any signal", "made"], // the GPS topic was already made, so it isn't added again
    ["why phones heat up while charging", "proven"],
  ]);
  assert.equal(map[1]?.proof, '7× its channel\'s normal: "Why your phone gets hot when charging overnight" (Ch a) https://www.youtube.com/shorts/a');
  assert.equal((state.hooks as unknown[]).length, 3);
  assert.deepEqual([state.costUsd, state.costs[0]?.step], [0.03, "hooks"]);
  assert.match(state.log.at(-1) ?? "", /hooks: 3 new hooks, 1 new proven topics$/);
});

test("the prompt lists only the newest 40 bank hooks, newest first", async (t) => {
  const s = setup(t, []);
  s.store.hookBank.set(Array.from({ length: 45 }, (_, i) => ({ hook: `Bank hook ${i}`, type: "Myth", added: "2026-11-01" })));
  const state = s.store.runState("2026-11-28");
  state.outliers = OUTLIERS;
  await run(state, s.deps);
  const listed = [...(s.prompts[0]?.text ?? "").matchAll(/^- \(Myth\) Bank hook (\d+)$/gm)].map((m) => Number(m[1]));
  assert.deepEqual([listed.length, listed[0], listed.at(-1)], [40, 44, 5]);
});

test("running hooks twice adds nothing the second time and doesn't call Claude", async (t) => {
  const s = setup(t, ANSWER);
  const state = s.store.runState("2026-11-28");
  state.outliers = OUTLIERS;
  await run(state, s.deps);
  await run(state, s.deps);
  assert.equal(s.prompts.length, 1);
  assert.equal(s.store.hookBank.get().length, 3);
  assert.equal((state.hooks as unknown[]).length, 3); // the first run's list is kept
  assert.match(state.log.at(-1) ?? "", /every outlier already has hooks/);
});

test("no outliers: no Claude call", async (t) => {
  const s = setup(t, ANSWER);
  const state = s.store.runState("2026-11-28");
  state.outliers = [];
  await run(state, s.deps);
  assert.deepEqual([s.prompts.length, state.hooks], [0, []]);
  assert.match(state.log.at(-1) ?? "", /no outliers today/);
});
