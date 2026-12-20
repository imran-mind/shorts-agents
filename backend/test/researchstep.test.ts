import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { run, type ResearchDeps } from "../src/agents/research.ts";
import { genreSchema, researchBriefSchema } from "../src/lib/schemas.ts";
import type { ask } from "../src/lib/llm.ts";
import { cfg, createStore } from "../src/lib/store.ts";
import type { Video } from "../src/lib/youtube.ts";

// S40.1: research measures my own channel and works out my genre; it never searches YouTube or reads other channels.

let n = 0;
const video = (channelId: string, views: number, title = `Video ${++n}`): Video => ({
  id: `${channelId}-${++n}`, url: `https://www.youtube.com/shorts/${channelId}-${n}`, title, channelId,
  channelTitle: `Title of ${channelId}`, publishedAt: "2026-11-20T00:00:00Z", seconds: 40, views, likes: null, comments: null,
});

/** A genre the fake Claude returns (it passes the code checks). */
const GENRE = {
  genre: "Phone tech explainers",
  topics: ["batteries", "chips", "displays", "cameras", "charging", "GPS"],
  excluded: ["phone unboxings", "celebrity phones", "prank calls", "phone deals"],
  searches: ["phone battery explained", "phone heat", "how chips work", "phone camera explained"],
};

/** A web research brief the fake AI returns: one social source and one unsourced fact for the code to drop. */
const BRIEF = {
  topic: "Phones run hot when charging fast", whyNow: "A new charging standard shipped in 2026-10.", summary: "Fast charging heats batteries.",
  facts: [
    { id: "F1", text: "Lithium-ion cells age faster above 35 °C.", sourceIds: ["S1"], date: "2025-05", kind: "fact" },
    { id: "F2", text: "Qi2 2.2 allows 25 W wireless charging.", sourceIds: ["S2"], date: "2026-10", kind: "news" },
    { id: "F3", text: "A phone left in a car can pass 50 °C.", sourceIds: ["S3"], date: "", kind: "example" },
    { id: "F4", text: "Made up number.", sourceIds: [], date: "", kind: "number" },
  ],
  sources: [
    { id: "S1", url: "https://batteryuniversity.com/article/bu-410", title: "Charging at high temperatures", publisher: "Battery University", date: "2025-05", tier: 3 },
    { id: "S2", url: "https://www.wirelesspowerconsortium.com/qi2", title: "Qi2", publisher: "WPC", date: "2026-10", tier: 1 },
    { id: "S3", url: "https://www.nist.gov/heat", title: "Heat", publisher: "NIST", date: "", tier: 2 },
    { id: "S4", url: "https://www.youtube.com/shorts/abc", title: "a Short", publisher: "YouTube", date: "", tier: 3 },
  ],
  timeline: [], angles: [{ id: "A1", title: "Myth buster", hook: "Your charger isn't the problem. Heat is?", why: "everyone charges" }],
  myths: [], openQuestions: [], confidence: "high",
};

function setup(t: TestContext, { key = true, brief = "ok" as "ok" | "fail" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "shorts-research-step-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root, () => new Date(2026, 10, 28, 9));
  const config = { ...cfg(), handle: "@me", research: { ...cfg().research, searches: ["phone heat"], channels: ["@cfgchan"] } };
  const mine = [video("UCme", 100), video("UCme", 200), video("UCme", 300)];
  const scanned: string[] = [];
  const handles: string[] = [];
  const genreCalls: string[] = [];
  const other: string[] = []; // any AI call but the genre and the web brief
  const briefCalls: { text: string; tools?: string[] }[] = [];
  const fakeAsk = (async (text: string, schema: { parse(v: unknown): unknown }, opts?: { tools?: string[] }) => {
    if (schema === researchBriefSchema) {
      briefCalls.push({ text, tools: opts?.tools });
      if (brief === "fail") throw new Error("overloaded");
      return { data: schema.parse(BRIEF), usage: { usd: 0.05, ms: 900 } };
    }
    if (schema !== genreSchema) {
      other.push(text);
      throw new Error("research made an AI call other than the genre");
    }
    genreCalls.push(text);
    return { data: schema.parse(GENRE), usage: { usd: 0.01, ms: 300 } };
  }) as typeof ask;
  const yt = {
    hasKey: () => key,
    channelByHandle: async (h: string) => {
      handles.push(h);
      return h === "@me" ? { id: "UCme", title: "Me", handle: h, uploadsPlaylistId: "UUUCme", subscribers: null, videoCount: 3 } : null;
    },
    lastShorts: async (playlist: string, k: number) => {
      scanned.push(playlist);
      return playlist === "UUUCme" ? mine.slice(0, k) : [];
    },
    // Not in ResearchDeps any more: a call would fail the test.
    search: async () => { throw new Error("search.list called"); },
    uploadsPlaylist: async () => { throw new Error("another channel looked up"); },
  };
  const deps: ResearchDeps = { store: { ...store, cfg: () => config }, yt, ask: fakeAsk, now: () => new Date(2026, 10, 28, 9) };
  return { deps, store, scanned, handles, genreCalls, other, briefCalls };
}

test("research reads only my own channel: no search, no other channels, no outliers", async (t) => {
  const s = setup(t);
  const state = s.store.runState("2026-11-28");
  await run(state, s.deps);
  assert.deepEqual([s.handles, s.scanned], [["@me"], ["UUUCme"]]); // research.channels (@cfgchan) is not read
  assert.equal(s.other.length, 0);
  assert.equal(state.outliers, undefined);
  assert.equal(state.genre, "Phone tech explainers");
  assert.equal(s.store.channelStats.get()?.median, 200);
  assert.ok(state.log.some((l) => /genre Phone tech explainers; my normal 200 views; no other channels searched/.test(l)));
  assert.deepEqual([Math.round(state.costUsd * 100) / 100, state.costs[0]?.step], [0.06, "research"]);
});

test("S40.2: one web research call; no topic = trend mode, the brief cleaned in code", async (t) => {
  const s = setup(t);
  const state = s.store.runState("2026-11-28");
  await run(state, s.deps);
  assert.equal(s.briefCalls.length, 1);
  assert.deepEqual(s.briefCalls[0]?.tools, ["WebSearch", "WebFetch"]);
  assert.match(s.briefCalls[0]?.text ?? "", /trend mode/);
  assert.match(s.briefCalls[0]?.text ?? "", /at most 6 times/);
  const b = state.research as { mode: string; topic: string; facts: { id: string; dated: boolean }[]; sources: { id: string; tier: number }[]; confidence: string; fresh: boolean };
  assert.equal(b.mode, "trend");
  assert.deepEqual(b.facts.map((f) => [f.id, f.dated]), [["F1", true], ["F2", false], ["F3", false]]); // F4 has no source; F1 is over a year old
  assert.deepEqual(b.sources.map((x) => [x.id, x.tier]), [["S2", 1], ["S3", 1], ["S1", 3]]); // the Short is dropped; nist.gov is official
  assert.equal(b.fresh, false);
  assert.match(state.log.at(-1) ?? "", /picked "Phones run hot when charging fast".*3 sourced facts from 3 sources, confidence high; 1 dated fact.*dropped 1 unsourced fact/);
});

test("S40.2: an asked topic is researched in its own words; a failed call leaves no brief and the run goes on", async (t) => {
  const s = setup(t);
  const state = s.store.runState("2026-11-28");
  state.requestedTopic = "Why phones get hot";
  await run(state, s.deps);
  assert.match(s.briefCalls[0]?.text ?? "", /The topic: "Why phones get hot"\. Research exactly this topic/);
  assert.deepEqual([(state.research as { topic: string }).topic, (state.research as { mode: string }).mode, (state.research as { whyNow: string }).whyNow], ["Why phones get hot", "topic", ""]);

  const f = setup(t, { brief: "fail" });
  const failed = f.store.runState("2026-11-28");
  await run(failed, f.deps);
  assert.equal(failed.research, undefined);
  assert.equal(failed.genre, "Phone tech explainers");
  assert.match(failed.log.at(-1) ?? "", /web research failed \(overloaded\)/);
});

test("without a YouTube key: no YouTube calls, the genre comes from the profile", async (t) => {
  const s = setup(t, { key: false });
  const state = s.store.runState("2026-11-28");
  await run(state, s.deps);
  assert.deepEqual([s.handles, s.scanned], [[], []]);
  assert.ok(s.genreCalls[0]?.includes("(none yet: use the profile)"));
  assert.equal(state.genre, "Phone tech explainers");
});

test("the genre is built once and reused until its inputs change", async (t) => {
  const s = setup(t);
  await run(s.store.runState("2026-11-28"), s.deps);
  await run(s.store.runState("2026-11-28"), s.deps);
  assert.equal(s.genreCalls.length, 1);
  assert.ok(s.genreCalls[0]?.includes("Its own recent Shorts (3):")); // my 3 Shorts' titles are the evidence
  const saved = s.store.genre.get();
  assert.deepEqual(saved.map((g) => [g.user, g.genre]), [["owner", "Phone tech explainers"]]);

  // A profile change means a new genre.
  const changed = { ...s.deps, store: { ...s.deps.store, cfg: () => ({ ...s.deps.store.cfg(), niche: "Cooking" }) } };
  await run(s.store.runState("2026-11-28"), changed);
  assert.equal(s.genreCalls.length, 2);
});

test("a new upload of mine doesn't rebuild the genre (only the profile or a week does)", async (t) => {
  const s = setup(t);
  await run(s.store.runState("2026-11-28"), s.deps);
  // My channel now has one more Short, and on the next run my channel can't even be measured: same genre both times.
  const lastShorts = s.deps.yt.lastShorts;
  const newUpload: ResearchDeps = {
    ...s.deps,
    yt: { ...s.deps.yt, lastShorts: async (p, k, m) => (p === "UUUCme" ? [video("UCme", 100, "My new Short"), ...(await lastShorts(p, k, m))] : lastShorts(p, k, m)) },
  };
  await run(s.store.runState("2026-11-28"), newUpload);
  await run(s.store.runState("2026-11-28"), { ...s.deps, yt: { ...s.deps.yt, channelByHandle: async () => null } });
  assert.equal(s.genreCalls.length, 1);

  // A week later it's worked out again, with my latest titles.
  await run(s.store.runState("2026-12-05"), { ...newUpload, now: () => new Date(2026, 11, 5, 9) });
  assert.equal(s.genreCalls.length, 2);
  assert.ok(s.genreCalls[1]?.includes("My new Short"));
});

test("checkGenre: counts, search length, placeholders, overlaps; tidyGenre drops duplicates", async () => {
  const { checkGenre, tidyGenre } = await import("../src/agents/genre.ts");
  assert.deepEqual(checkGenre(GENRE), []);
  const bad = checkGenre({ genre: "[NICHE]", topics: ["a"], excluded: ["batteries", "b", "c", "d"], searches: ["one", "a b", "c d", "e f"] });
  assert.ok(bad.some((f) => f.startsWith("topics: give 6 to 15")));
  assert.ok(bad.some((f) => f.includes('search "one"')));
  assert.ok(bad.some((f) => f.startsWith("no [placeholders]")));
  assert.deepEqual(tidyGenre({ ...GENRE, topics: ["GPS", "gps ", " Chips"] }).topics, ["GPS", "Chips"]);
});

