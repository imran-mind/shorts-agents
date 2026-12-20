import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  isMade, madeLines, markToday, performanceSummary, provenLines, run, seedMadeTopics, type StrategyDeps,
} from "../src/agents/strategy.ts";
import type { ask } from "../src/lib/llm.ts";
import type { ContentMap, Strategy } from "../src/lib/schemas.ts";
import { cfg, createStore } from "../src/lib/store.ts";

const added = "2026-11-01";
const pick = (topic: string, fromMap = true): Strategy => ({ topic, fromMap, angle: "a", twist: "t", takeaway: "k", why: "w" });

function temp(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "shorts-strategy-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return createStore(root, () => new Date(2026, 10, 28, 9));
}

const STATS = {
  date: "2026-11-28", median: 200, basedOn: 4,
  shorts: [
    { id: "m1", title: "Why Git rebase scares people", views: 900, multiple: 4.5 },
    { id: "m2", title: "Tabs vs spaces", views: 100, multiple: 0.5 },
    { id: "m3", title: "What a load balancer does", views: 300, multiple: 1.5 },
    { id: "m4", title: "How DNS works", views: 200, multiple: 1 },
  ],
};

test("seed adds each of my Shorts once as made", (t) => {
  const store = temp(t);
  assert.equal(seedMadeTopics(store), 0); // no channel stats yet
  store.channelStats.set(STATS);
  assert.equal(seedMadeTopics(store), 4);
  assert.equal(seedMadeTopics(store), 0);
  const first = store.contentMap.get()[0];
  assert.deepEqual([first?.topic, first?.status, first?.videoId], ["Why Git rebase scares people", "made", "m1"]);
  assert.match(String(first?.proof), /shorts\/m1 \(900 views\)/);
});

test("performance summary: best and weakest, or no history", () => {
  const text = performanceSummary(STATS);
  assert.match(text, /^Our normal is 200 views \(median of our newest 4 Shorts\)\./);
  assert.match(text, /best recent Shorts:\n- 4\.5× \(900 views\): Why Git rebase/);
  assert.match(text, /weakest recent Shorts:\n- 0\.5× \(100 views\): Tabs vs spaces/);
  assert.match(performanceSummary(null), /No history yet/);
  assert.match(performanceSummary({ ...STATS, median: null, shorts: [] }), /No history yet/);
});

const MAP: ContentMap = [
  { topic: "how DNS works", status: "made", added },
  { topic: "why code review takes forever", status: "proven", proof: "5× on Some Channel", added },
  { topic: "rubber duck debugging", status: "remix", proof: "our hit", added },
  { topic: "old pick from yesterday", status: "today", was: "proven", run: "2026-11-27", added },
];

test("prompt lists: proven and remix to pick from; made and other runs' picks to avoid", () => {
  assert.equal(provenLines(MAP), "- why code review takes forever — 5× on Some Channel\n- rubber duck debugging — our hit");
  assert.equal(madeLines(MAP, "2026-11-28"), "- how DNS works\n- old pick from yesterday");
  assert.equal(madeLines(MAP, "2026-11-27"), "- how DNS works"); // a run's own pick isn't "made"
});

test("isMade matches made topics in other words only", () => {
  assert.equal(isMade(MAP, "How does DNS work?"), true);
  assert.equal(isMade(MAP, "why code review takes forever"), false); // proven, not made
});

test("markToday: picks a map topic, returns the old pick to what it was, adds invented topics", () => {
  const next = markToday(MAP, pick("Why code review takes forever"), "2026-11-28", "2026-11-28");
  assert.deepEqual(next.map((t) => [t.topic, t.status]), [
    ["how DNS works", "made"],
    ["why code review takes forever", "today"],
    ["rubber duck debugging", "remix"],
    ["old pick from yesterday", "proven"],
  ]);
  assert.deepEqual([next[1]?.was, next[1]?.run, next[3]?.run], ["proven", "2026-11-28", undefined]);

  const again = markToday(next, pick("Why your CI is slow", false), "2026-11-28", "2026-11-28");
  assert.deepEqual(again.map((t) => t.status), ["made", "proven", "remix", "proven", "today"]); // re-running moves the pick
  assert.deepEqual([again[4]?.topic, again[4]?.was, again[4]?.proof], ["Why your CI is slow", "idea", "invented by strategy"]);
});

// ---------- The step, with a fake Claude ----------

function setup(t: TestContext, answers: Strategy[]) {
  const store = temp(t);
  store.channelStats.set(STATS);
  store.contentMap.set([{ topic: "why code review takes forever", status: "proven", proof: "5× on Some Channel", added }]);
  store.lessons.set([{ lesson: "Show the code on screen in the first second", from: "e03", date: "2026-11-20" }]);
  const prompts: string[] = [];
  const fakeAsk = (async (text: string, schema: { parse(v: unknown): unknown }) => {
    prompts.push(text);
    const answer = answers[prompts.length - 1] ?? answers.at(-1);
    return { data: schema.parse(answer), usage: { usd: 0.01, ms: 300 } };
  }) as typeof ask;
  const deps: StrategyDeps = { store: { ...store, cfg }, ask: fakeAsk };
  return { store, deps, prompts };
}

test("strategy seeds my Shorts, sends every input (no outliers), saves the topic and marks it today", async (t) => {
  const s = setup(t, [pick("why code review takes forever")]);
  const state = s.store.runState("2026-11-28");
  state.outliers = [{ id: "x", url: "u", title: "Code review horror", channel: "c", views: 5000, channelNormal: 1000, multiple: 5 }];
  await run(state, s.deps);

  const sent = s.prompts[0] ?? "";
  assert.ok(sent.includes(`Channel: ${cfg().channel}`));
  assert.match(sent, /Our normal is 200 views/);
  assert.match(sent, /- Show the code on screen in the first second \(from e03\)/);
  assert.match(sent, /- why code review takes forever — 5× on Some Channel/);
  assert.match(sent, /Already made \(never repeat\):\n- Why Git rebase scares people/);
  assert.doesNotMatch(sent, /Code review horror|outlier/i); // S40.1: an older run's outliers never reach the prompt
  assert.doesNotMatch(sent, /\{\{/);

  assert.deepEqual(state.topic, pick("why code review takes forever"));
  assert.equal(s.store.contentMap.get().find((m) => m.topic === "why code review takes forever")?.status, "today");
  assert.deepEqual([state.costUsd, state.costs[0]?.step], [0.01, "strategy"]);
});

test("a made topic gets one retry, then the step fails", async (t) => {
  const retried = setup(t, [pick("How DNS works"), pick("why code review takes forever")]);
  const state = retried.store.runState("2026-11-28");
  await run(state, retried.deps);
  assert.equal(retried.prompts.length, 2);
  assert.match(retried.prompts[1] ?? "", /Your previous pick, "How DNS works", repeats a topic/);
  assert.equal((state.topic as Strategy).topic, "why code review takes forever");

  const failing = setup(t, [pick("How DNS works")]);
  await assert.rejects(run(failing.store.runState("2026-11-28"), failing.deps), /already-made topic twice/);
});
