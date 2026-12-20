import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { briefBlock } from "../src/agents/factcheck.ts";
import { run as hooks } from "../src/agents/hooks.ts";
import { run as strategy, type StrategyDeps } from "../src/agents/strategy.ts";
import { briefText, cleanBrief, httpsHost, lastDayOf, rankSources, tierOf } from "../src/lib/brief.ts";
import type { ask } from "../src/lib/llm.ts";
import type { ResearchBriefRaw } from "../src/lib/schemas.ts";
import { cfg, createStore } from "../src/lib/store.ts";

// S40.2: the web research brief's clean-up in code, and the steps that read it.

const NOW = new Date(Date.UTC(2026, 11, 20));
const raw = (over: Partial<ResearchBriefRaw> = {}): ResearchBriefRaw => ({
  topic: " DNS caching ", whyNow: "ignored for a given topic", summary: "DNS answers are cached.",
  facts: [
    { id: "F1", text: "Resolvers cache answers for the record's TTL.", sourceIds: ["S1"], date: "", kind: "fact" },
    { id: "F2", text: "Cloudflare's 1.1.1.1 launched in April 2018.", sourceIds: ["S2", "S9"], date: "2018-04", kind: "news" },
    { id: "F3", text: "resolvers cache answers for the record's TTL!", sourceIds: ["S3"], date: "", kind: "fact" }, // a repeat
    { id: "F4", text: "A blog says so.", sourceIds: ["S5"], date: "", kind: "fact" }, // its only source is dropped
    { id: "F5", text: "A TTL of 300 means five minutes.", sourceIds: ["S3"], date: "", kind: "number" },
  ],
  sources: [
    { id: "S1", url: "https://www.rfc-editor.org/rfc/rfc1035", title: "RFC 1035", publisher: "", date: "1987-11", tier: 3 },
    { id: "S2", url: "https://blog.cloudflare.com/announcing-1111/", title: "1.1.1.1", publisher: "Cloudflare", date: "2018-04-01", tier: 1 },
    { id: "S3", url: "https://developer.mozilla.org/en-US/docs/Glossary/TTL", title: "TTL", publisher: "MDN", date: "2025-01-02", tier: 2 },
    { id: "S4", url: "http://example.com/plain", title: "not https", publisher: "x", date: "", tier: 1 },
    { id: "S5", url: "https://www.reddit.com/r/dns", title: "a thread", publisher: "Reddit", date: "", tier: 3 },
    { id: "S6", url: "https://medium.com/@someone/dns", title: "a post", publisher: "Medium", date: "2026-01", tier: 1 },
    { id: "S1", url: "https://example.org/again", title: "same id", publisher: "", date: "", tier: 1 },
  ],
  timeline: [{ when: "1987", what: "RFC 1035" }],
  angles: [
    { id: "A1", title: "Why your change didn't show", hook: "You changed DNS. Why does it still point to the old server?", why: "everyone hits it" },
    { id: "A2", title: "why your change didn't show", hook: "dupe", why: "dupe" },
  ],
  myths: [
    { myth: "DNS changes are instant.", truth: "They wait for the TTL.", sourceIds: ["S3"] },
    { myth: "Unsourced", truth: "x", sourceIds: ["S5"] },
  ],
  openQuestions: ["How long every ISP really keeps answers"],
  confidence: "high",
  ...over,
});

test("httpsHost, tierOf and lastDayOf", () => {
  assert.equal(httpsHost("https://www.Example.com/a"), "example.com");
  assert.equal(httpsHost("http://example.com"), null);
  assert.equal(httpsHost("javascript:alert(1)"), null);
  assert.deepEqual(
    ["www.nist.gov", "uidai.gov.in", "who.int", "docs.python.org", "arxiv.org", "cs.stanford.edu", "reuters.com", "en.wikipedia.org", "dev.to", "someone.substack.com", "unknown.dev"].map((h) => tierOf(h, 2)),
    [1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 2],
  );
  assert.equal(tierOf("unknown.dev", 9), 4);
  assert.equal(lastDayOf("2024")?.toISOString().slice(0, 10), "2024-12-31");
  assert.equal(lastDayOf("2024-02")?.toISOString().slice(0, 10), "2024-02-29");
  assert.equal(lastDayOf("2024-02-10")?.toISOString().slice(0, 10), "2024-02-10");
  assert.deepEqual([lastDayOf(""), lastDayOf("March 2024"), lastDayOf("2024-13")], [null, null, null]);
});

test("rankSources: tier first, then newest, undated last within a tier", () => {
  const ranked = rankSources([
    { id: "a", tier: 2, date: "2020" }, { id: "b", tier: 1, date: "" }, { id: "c", tier: 2, date: "2025-06" }, { id: "d", tier: 1, date: "2019" },
  ]);
  assert.deepEqual(ranked.map((s) => s.id), ["d", "b", "c", "a"]);
});

test("cleanBrief: https only, no social sites, sourced facts, ranks, dated facts, caps", () => {
  const b = cleanBrief(raw(), { mode: "topic", now: NOW, freshDays: 365 });
  assert.equal(b.topic, "DNS caching");
  assert.equal(b.whyNow, "");
  // S4 (http), S5 (reddit) and the second S1 go; MDN is docs-like (developer.) → 1, the RFC a standards body → 1,
  // an unknown site keeps the AI's tier, medium is a blog → 4 whatever the AI said.
  assert.deepEqual(b.sources.map((s) => [s.id, s.tier]), [["S3", 1], ["S2", 1], ["S1", 1], ["S6", 4]]);
  assert.equal(b.sources.find((s) => s.id === "S1")?.publisher, "rfc-editor.org"); // an empty publisher becomes the host
  assert.deepEqual(b.facts.map((f) => [f.id, f.sourceIds, f.dated]), [["F1", ["S1"], true], ["F2", ["S2"], true], ["F5", ["S3"], true]]);
  assert.equal(b.facts[0]?.date, "1987-11"); // no own date: its source's
  assert.deepEqual(b.myths.map((m) => m.myth), ["DNS changes are instant."]);
  assert.deepEqual(b.angles.map((a) => a.id), ["A1"]);
  assert.deepEqual([b.confidence, b.fresh, b.dropped], ["high", false, { facts: 2, sources: 3 }]);
  assert.equal(b.at, NOW.toISOString());

  // Fewer than 3 sourced facts: low confidence whatever the AI said. Trend mode keeps why-now.
  const low = cleanBrief(raw({ facts: raw().facts.slice(0, 2) }), { mode: "trend", now: NOW, freshDays: 365 * 50 });
  assert.deepEqual([low.confidence, low.fresh, low.whyNow], ["low", true, "ignored for a given topic"]);

  // At most 15 facts and 5 angles.
  const many = cleanBrief(
    raw({
      facts: Array.from({ length: 20 }, (_, i) => ({ id: `F${i}`, text: `Fact number ${i}`, sourceIds: ["S3"], date: "", kind: "fact" as const })),
      angles: Array.from({ length: 7 }, (_, i) => ({ id: `A${i}`, title: `Angle ${i}`, hook: "h", why: "w" })),
    }),
    { mode: "topic", now: NOW, freshDays: 365 },
  );
  assert.deepEqual([many.facts.length, many.angles.length], [15, 5]);
});

test("briefText: facts with their sources, dated marks, angles, myths, open questions, low confidence advice", () => {
  const text = briefText(cleanBrief(raw(), { mode: "topic", now: NOW, freshDays: 365 }));
  assert.match(text, /F5: A TTL of 300 means five minutes\. \[number, dated: may be out of date\] — MDN 2025-01-02 https:\/\/developer\.mozilla\.org/);
  assert.match(text, /F1: .*\[fact, dated: may be out of date\]/);
  assert.match(text, /A1: Why your change didn't show — You changed DNS/);
  assert.match(text, /Myth: DNS changes are instant\. Truth: They wait for the TTL\./);
  assert.match(text, /Not settled \(never state these as fact\):\n- How long every ISP/);
  assert.doesNotMatch(text, /reddit/);
  const low = briefText(cleanBrief(raw({ facts: [] }), { mode: "topic", now: NOW, freshDays: 365 }));
  assert.match(low, /Confidence: low \(few sourced facts: keep the script general/);
});

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "shorts-brief-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return createStore(root, () => new Date(2026, 11, 20, 9));
}

test("hooks: when scoring fails, this video's hooks are the brief's angles (nothing in the bank)", async (t) => {
  const store = setup(t);
  const state = store.runState("2026-12-20");
  state.research = cleanBrief(raw(), { mode: "topic", now: NOW, freshDays: 365 });
  // S41.7: the hooks step asks the AI for scored hooks; this test covers the fallback when that fails.
  await hooks(state, { store, ask: async () => { throw new Error("offline in tests"); } } as never);
  assert.deepEqual(state.hooks, [{ hook: "You changed DNS. Why does it still point to the old server?", type: "Why your change didn't show" }]);
  assert.deepEqual([store.hookBank.get(), state.costUsd], [[], 0]);
});

test("strategy: the brief goes into the prompt; a trend pick is the topic; an asked topic still wins", async (t) => {
  const store = setup(t);
  const prompts: string[] = [];
  const fakeAsk = (async (text: string, schema: { parse(v: unknown): unknown }) => {
    prompts.push(text);
    return { data: schema.parse({ topic: "something else", fromMap: false, angle: "a", twist: "t", takeaway: "k.", why: "w" }), usage: { usd: 0, ms: 1 } };
  }) as typeof ask;
  const deps: StrategyDeps = { store: { ...store, cfg }, ask: fakeAsk };

  const trend = store.runState("2026-12-20");
  trend.research = cleanBrief(raw({ topic: "DNS over HTTPS by default" }), { mode: "trend", now: NOW, freshDays: 365 });
  await strategy(trend, deps);
  assert.equal((trend.topic as { topic: string }).topic, "DNS over HTTPS by default");
  assert.match(prompts[0] ?? "", /The research picked today's topic from fresh news in our genre: "DNS over HTTPS by default"/);
  assert.match(prompts[0] ?? "", /F5: A TTL of 300 means five minutes/);

  const asked = store.runState("2026-12-20-2");
  asked.requestedTopic = "My topic";
  asked.research = cleanBrief(raw({ topic: "My topic" }), { mode: "topic", now: NOW, freshDays: 365 });
  await strategy(asked, deps);
  assert.equal((asked.topic as { topic: string }).topic, "My topic");
  assert.doesNotMatch(prompts[1] ?? "", /The research picked/);

  const old = store.runState("2026-12-20-3");
  await strategy(old, deps);
  assert.match(prompts[2] ?? "", /no web research for this run/);
});

test("fact check: the brief is given with the rule to check against it first", () => {
  assert.match(briefBlock({}), /no research brief for this run: check every claim on the web/);
  const block = briefBlock({ research: cleanBrief(raw(), { mode: "topic", now: NOW, freshDays: 365 }) });
  assert.match(block, /F1: Resolvers cache answers/);
  assert.match(block, /Check each claim against these facts and their sources first/);
});
