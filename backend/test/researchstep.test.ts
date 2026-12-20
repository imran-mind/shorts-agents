import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { run, type ResearchDeps } from "../src/agents/research.ts";
import { genreSchema } from "../src/lib/schemas.ts";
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

function setup(t: TestContext, { key = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "shorts-research-step-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root, () => new Date(2026, 10, 28, 9));
  const config = { ...cfg(), handle: "@me", research: { ...cfg().research, searches: ["phone heat"], channels: ["@cfgchan"] } };
  const mine = [video("UCme", 100), video("UCme", 200), video("UCme", 300)];
  const scanned: string[] = [];
  const handles: string[] = [];
  const genreCalls: string[] = [];
  const other: string[] = []; // any AI call but the genre
  const fakeAsk = (async (text: string, schema: { parse(v: unknown): unknown }) => {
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
  return { deps, store, scanned, handles, genreCalls, other };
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
  assert.match(state.log.at(-1) ?? "", /genre Phone tech explainers; my normal 200 views; no other channels searched/);
  assert.deepEqual([state.costUsd, state.costs[0]?.step], [0.01, "research"]);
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

