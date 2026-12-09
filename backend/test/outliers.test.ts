import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  applyTopicLabels, buildQueries, dropMadeTopics, findOutliers, fitShares, outlierLines, rankOutliers, rankWithTopic, run, topicOutliers,
  type ResearchDeps,
} from "../src/agents/research.ts";
import { genreSchema, titleFitSchema } from "../src/lib/schemas.ts";
import { setLive } from "../src/lib/live.ts";
import type { ask } from "../src/lib/llm.ts";
import type { Outlier } from "../src/lib/schemas.ts";
import { cfg, createStore } from "../src/lib/store.ts";
import type { Video } from "../src/lib/youtube.ts";

let n = 0;
const video = (channelId: string, views: number, title = `Video ${++n}`): Video => ({
  id: `${channelId}-${++n}`, url: `https://www.youtube.com/shorts/${channelId}-${n}`, title, channelId,
  channelTitle: `Title of ${channelId}`, publishedAt: "2026-11-20T00:00:00Z", seconds: 40, views, likes: null, comments: null,
});
const outlier = (id: string, multiple: number): Outlier => ({
  id, url: "", title: id, channel: "c", views: multiple * 100, channelNormal: 100, multiple,
});

test("findOutliers keeps views ≥ threshold × median, the threshold included", () => {
  const shorts = [video("A", 100), video("A", 299), video("A", 300, "Exactly 3x"), video("A", 1234, "Big")];
  const found = findOutliers(shorts, 100, 3);
  assert.deepEqual(found.map((o) => [o.title, o.multiple, o.channelNormal, o.channel]), [
    ["Exactly 3x", 3, 100, "Title of A"],
    ["Big", 12.34, 100, "Title of A"],
  ]);
});

test("rankOutliers removes duplicate videos, sorts by multiple and keeps 15", () => {
  const many = Array.from({ length: 20 }, (_, i) => outlier(`v${i}`, 3 + i));
  const ranked = rankOutliers([...many, outlier("v0", 50), outlier("v1", 1)]);
  assert.equal(ranked.length, 15);
  assert.deepEqual(ranked.slice(0, 2).map((o) => [o.id, o.multiple]), [["v0", 50], ["v19", 22]]);
  assert.equal(new Set(ranked.map((o) => o.id)).size, 15);
});

test("dropMadeTopics drops only topics I've made, by fuzzy title", () => {
  const added = "2026-11-01";
  const map = [
    { topic: "why phones get hot", status: "made" as const, added },
    { topic: "GPS accuracy", status: "proven" as const, added },
  ];
  const os = [
    { ...outlier("a", 4), title: "Why your phone gets SO hot 🔥" },
    { ...outlier("b", 5), title: "GPS accuracy explained" },
  ];
  const { kept, dropped } = dropMadeTopics(os, map);
  assert.deepEqual([kept.map((o) => o.id), dropped.map((o) => o.id)], [["b"], ["a"]]);
});

// ---------- The whole step against a fake YouTube ----------

interface FakeChannel { title: string; shorts: Video[] }

/** A genre the fake Claude returns (it passes the code checks). */
const GENRE = {
  genre: "Phone tech explainers",
  topics: ["batteries", "chips", "displays", "cameras", "charging", "GPS"],
  excluded: ["phone unboxings", "celebrity phones", "prank calls", "phone deals"],
  searches: ["phone battery explained", "phone heat", "how chips work", "phone camera explained"],
};

/**
 * `offTopic` titles get labelled off-topic by the fake Claude; `unlabelled` titles get no label;
 * `offGenre` channels' titles are all labelled as not fitting the genre.
 */
function setup(t: TestContext, { key = true, offTopic = [] as string[], unlabelled = [] as string[], offGenre = [] as string[] } = {}) {
  const root = mkdtempSync(join(tmpdir(), "shorts-outliers-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root, () => new Date(2026, 10, 28, 9));
  const config = {
    ...cfg(),
    handle: "@me",
    research: { ...cfg().research, searches: ["phone heat", "..."], channels: ["@cfgchan"], maxDiscover: 2 },
  };

  const hundreds = (id: string, k: number) => Array.from({ length: k }, () => video(id, 100));
  const channels: Record<string, FakeChannel> = {
    UCme: { title: "Me", shorts: hundreds("UCme", 3) },
    UCcfg: { title: "Config Channel", shorts: [...hundreds("UCcfg", 5), video("UCcfg", 300, "Three times"), video("UCcfg", 500, "Five times")] },
    UCkeep: { title: "Kept", shorts: [video("UCkeep", 1000), video("UCkeep", 1000), video("UCkeep", 9000, "Why your phone gets hot")] },
    UCdrop: { title: "Dropped", shorts: [video("UCdrop", 10), video("UCdrop", 99_999)] },
    UCnew1: { title: "New low", shorts: [video("UCnew1", 20), video("UCnew1", 20), video("UCnew1", 900)] },
    UCnew2: { title: "New good", shorts: [video("UCnew2", 200), video("UCnew2", 200), video("UCnew2", 800, "Four times")] },
    UCnew3: { title: "New third", shorts: [video("UCnew3", 50)] },
  };
  store.discoveredChannels.set([
    { channelId: "UCkeep", title: "Kept", why: "earlier", found: "2026-11-01", keep: true },
    { channelId: "UCdrop", title: "Dropped", why: "earlier", found: "2026-11-01", keep: false },
  ]);
  store.contentMap.set([{ topic: "why phones get hot", status: "made", added: "2026-11-01" }]);

  const scanned: string[] = [];
  const searched: string[] = [];
  const published: string[] = [];
  const asked: { prompt: string; model?: string }[] = []; // the off-topic calls
  const genreCalls: string[] = [];
  const fitCalls: string[] = [];
  const titleOf = new Map(Object.values(channels).flatMap((c) => c.shorts.map((v) => [v.id, v.title] as const)));
  const fakeAsk = (async (text: string, schema: { parse(v: unknown): unknown }, opts?: { model?: string }) => {
    const ids = [...text.matchAll(/^(\S+) \| /gm)].map((m) => m[1] ?? "");
    if (schema === genreSchema) {
      genreCalls.push(text);
      return { data: schema.parse(GENRE), usage: { usd: 0.01, ms: 300 } };
    }
    if (schema === titleFitSchema) {
      fitCalls.push(text);
      const labels = ids.map((id) => ({ id, fits: !offGenre.some((c) => id.startsWith(`${c}-`)) }));
      return { data: schema.parse({ labels }), usage: { usd: 0.01, ms: 300 } };
    }
    asked.push({ prompt: text, model: opts?.model });
    const labels = ids
      .filter((id) => !unlabelled.includes(titleOf.get(id) ?? ""))
      .map((id) => ({ id, onTopic: !offTopic.includes(titleOf.get(id) ?? ""), note: "fake note" }));
    return { data: schema.parse({ labels }), usage: { usd: 0.02, ms: 500 } };
  }) as typeof ask;
  const handles: Record<string, string> = { "@me": "UCme", "@cfgchan": "UCcfg" };
  const deps: ResearchDeps = {
    store: { ...store, cfg: () => config },
    yt: {
      hasKey: () => key,
      channelByHandle: async (h) => {
        const id = handles[h];
        const c = id ? channels[id] : undefined;
        return id && c ? { id, title: c.title, handle: h, uploadsPlaylistId: `UU${id}`, subscribers: null, videoCount: 0 } : null;
      },
      uploadsPlaylist: async (id) => (channels[id] ? `UU${id}` : null),
      lastShorts: async (playlist, k) => {
        const id = playlist.slice(2);
        scanned.push(id);
        return channels[id]?.shorts.slice(0, k) ?? [];
      },
      search: async (q, opts) => {
        searched.push(q);
        published.push(opts?.publishedAfter ?? "");
        // Hits from my channel and a known one are ignored; new channels rank by their best hit.
        return [video("UCme", 1), video("UCkeep", 1), video("UCnew1", 5000), video("UCnew2", 9000), video("UCnew3", 100)].map(
          (v) => ({ ...v, channelTitle: channels[v.channelId]?.title ?? "" }),
        );
      },
    },
    ask: fakeAsk,
    now: () => new Date(2026, 10, 28, 9),
  };
  return { deps, store, scanned, searched, published, asked, genreCalls, fitCalls };
}

test("research finds outliers across config, kept and newly discovered channels", async (t) => {
  const s = setup(t);
  const state = s.store.runState("2026-11-28");
  const lines: string[] = [];
  const before = setLive((l) => void lines.push(l));
  t.after(() => setLive(before));
  await run(state, s.deps);

  // Live logs narrate each lookup as it happens (none of it goes into the run file's log).
  assert.ok(lines.some((l) => l.startsWith("▸ my channel: ") && l.includes("normal 100 views")), lines.join("|"));
  assert.ok(lines.includes('🔎 YouTube search "phone heat"'));
  assert.ok(lines.includes("▸ your genre (worked out again): Phone tech explainers"), lines.join("|"));
  assert.ok(lines.some((l) => /^▸ \d+ Shorts from the last 180 days, best ".*" 9k views$/.test(l)), lines.join("|"));
  assert.ok(lines.some((l) => l.startsWith("★ outlier \"Five times\" ") && l.endsWith("(5.0×)")), lines.join("|"));
  assert.ok(lines.some((l) => l.includes("too small to compare")));
  assert.ok(lines.includes("· skipped 1 outlier on topics I've already made"));
  assert.ok(!state.log.some((l) => l.includes("🔎")));

  // My genre's searches, then my own ("phone heat" only once; the "..." placeholder skipped); recent Shorts only.
  assert.deepEqual(s.searched, ["phone battery explained", "phone heat", "how chips work", "phone camera explained"]);
  assert.equal(new Set(s.published).size, 1);
  assert.match(s.published[0] ?? "", /^2026-06-01T/); // 180 days before 28 Nov
  // No UCdrop; all three new channels are checked (maxDiscover 2 × 3 candidates for the genre check).
  assert.deepEqual(s.scanned.toSorted(), ["UCcfg", "UCkeep", "UCme", "UCnew1", "UCnew2", "UCnew3"]);
  assert.deepEqual(
    (state.outliers as Outlier[]).map((o) => [o.title, o.multiple, o.channelNormal]),
    [["Five times", 5, 100], ["Four times", 4, 200], ["Three times", 3, 100]],
  ); // "Why your phone gets hot" (9×) is a topic I've made; UCnew1's median 20 is too low

  const discovered = s.store.discoveredChannels.get();
  assert.deepEqual(discovered.slice(2).map((d) => [d.channelId, d.keep, d.median, d.found]), [
    ["UCnew2", true, 200, "2026-11-28"],
    ["UCnew1", false, 20, "2026-11-28"],
    ["UCnew3", true, 50, "2026-11-28"],
  ]);
  assert.match(discovered[2]?.why ?? "", /^search "phone battery explained": ".*" \(9,000 views\)$/); // the first search that found it
  assert.equal(s.store.channelStats.get()?.median, 100); // my channel was measured first
  assert.match(state.log.at(-1) ?? "", /3 outliers from 5 channels \(3 new, 1 under a median of 50, 1 already made, 0 off-topic, 0 channels off-genre\); genre: Phone tech explainers/);
});

test("running research again the same day adds no duplicate channels", async (t) => {
  const s = setup(t);
  await run(s.store.runState("2026-11-28"), s.deps);
  await run(s.store.runState("2026-11-28"), s.deps);
  const ids = s.store.discoveredChannels.get().map((d) => d.channelId);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes("UCnew3")); // the second run discovers the next new channel
});

test("without a YouTube key: no outliers today, and no calls", async (t) => {
  const s = setup(t, { key: false });
  const state = s.store.runState("2026-11-28");
  await run(state, s.deps);
  assert.deepEqual(state.outliers, []);
  assert.match(state.log.at(-1) ?? "", /no YouTube API key \(Profile → Connections → YouTube\), so no outliers today/);
  assert.deepEqual([s.scanned, s.searched], [[], []]);
});

// ---------- Off-topic filter (S2.4) ----------

test("applyTopicLabels drops off-topic outliers and keeps unlabelled ones", () => {
  const os = [outlier("a", 9), outlier("b", 8), outlier("c", 7)];
  const r = applyTopicLabels(os, [
    { id: "a", onTopic: true, note: "fits" },
    { id: "b", onTopic: false, note: "politics" },
    { id: "zzz", onTopic: false, note: "not one of ours" },
  ]);
  assert.deepEqual(r.onTopic.map((o) => o.id), ["a", "c"]);
  assert.deepEqual(r.offTopic, [{ id: "b", title: "b", channel: "c", note: "politics" }]);
  assert.equal(r.unlabelled, 1);
});

test("outlierLines puts each outlier on one line", () => {
  assert.equal(outlierLines([{ ...outlier("x1", 3), title: "Two\nlines", channel: "Ch" }]), "x1 | Ch | Two lines");
});

test("research drops off-topic outliers, saves them with notes, and logs the cost", async (t) => {
  const s = setup(t, { offTopic: ["Four times"] });
  const state = s.store.runState("2026-11-28");
  await run(state, s.deps);

  assert.equal(s.asked.length, 1);
  const sent = s.asked[0]?.prompt ?? "";
  assert.equal(s.asked[0]?.model, "haiku"); // config.models.research (E21: the cheapest by default)
  assert.ok(sent.includes(`Channel: ${cfg().channel}`)); // the channel profile is in the prompt
  assert.ok(sent.includes("Its genre (worked out from its own Shorts): Phone tech explainers")); // and the genre
  assert.ok(sent.includes("It is NOT: phone unboxings, celebrity phones, prank calls, phone deals"));
  for (const title of ["Five times", "Four times", "Three times"]) assert.ok(sent.includes(` | ${title}\n`) || sent.endsWith(` | ${title}`), title);
  assert.ok(!sent.includes("Why your phone gets hot")); // made topics are dropped before the call

  assert.deepEqual((state.outliers as Outlier[]).map((o) => o.title), ["Five times", "Three times"]);
  assert.deepEqual((state.offTopic as { title: string; note: string }[]).map((o) => [o.title, o.note]), [["Four times", "fake note"]]);
  // Three Claude calls: the genre, the channel fit, the off-topic labels.
  assert.deepEqual(state.costs, [{ step: "research", usd: 0.01, ms: 300 }, { step: "research", usd: 0.01, ms: 300 }, { step: "research", usd: 0.02, ms: 500 }]);
  assert.match(state.log.at(-1) ?? "", /2 outliers .* 1 off-topic, 0 channels off-genre\)/);
});

test("an outlier Claude didn't label is kept, and noted", async (t) => {
  const s = setup(t, { unlabelled: ["Three times"] });
  const state = s.store.runState("2026-11-28");
  await run(state, s.deps);
  assert.equal((state.outliers as Outlier[]).length, 3);
  assert.ok(state.log.some((l) => l.includes("1 outliers got no topic label and were kept")));
});

test("no outliers means no Claude call", async (t) => {
  const s = setup(t, { key: false });
  await run(s.store.runState("2026-11-28"), s.deps);
  assert.equal(s.asked.length, 0);
});

// ---------- Genre guard (S2.6) ----------

test("buildQueries: my topic first, then my genre's, then my own; no duplicates; at most 8", () => {
  assert.deepEqual(
    buildQueries("What is an  AI model", ["ai model explained", "how llms work"], ["How LLMs work", "rag"]).map((q) => [q.query, q.fromTopic]),
    [["What is an AI model", true], ["What is an AI model explained", true], ["ai model explained", false], ["how llms work", false], ["rag", false]],
  );
  assert.equal(buildQueries(undefined, Array.from({ length: 12 }, (_, i) => `q ${i}`), []).length, 8);
});

test("fitShares: the share of labelled titles that fit; too few labels says nothing", () => {
  const v = (id: string): Video => ({ ...video("X", 1), id });
  const samples = new Map([
    ["A", ["a1", "a2", "a3", "a4", "a5"].map(v)],
    ["B", ["b1", "b2", "b3", "b4", "b5", "b6"].map(v)],
    ["C", ["c1", "c2"].map(v)],
  ]);
  const labels = [
    ...["a1", "a2", "a3", "a4", "a5"].map((id) => ({ id, fits: id !== "a5" })),
    { id: "b1", fits: true }, { id: "b2", fits: false }, // only 2 of 6 labelled: can't tell
    { id: "c1", fits: false }, { id: "c2", fits: false },
  ];
  const r = fitShares(samples, labels);
  assert.deepEqual(r.get("A"), { share: 0.8, labelled: 5, fitting: 4 });
  assert.equal(r.get("B"), null);
  assert.deepEqual(r.get("C"), { share: 0, labelled: 2, fitting: 0 }); // a channel with 2 Shorts: both labelled is enough
});

test("topic outliers: hits that beat their channel's normal, ranked before the rest", () => {
  const hits = [video("A", 5000, "AI models explained"), video("B", 900), video("Z", 99_999)];
  const found = topicOutliers(hits, new Map([["A", 100], ["B", 1000]]), 3);
  assert.deepEqual(found.map((o) => [o.title, o.multiple, o.fromTopic]), [["AI models explained", 50, true]]); // Z: normal unknown
  const ranked = rankWithTopic([outlier("x", 90), ...found, outlier("y", 4)]);
  assert.deepEqual(ranked.map((o) => o.title), ["AI models explained", "x", "y"]);
});

test("an off-genre channel is never scanned for outliers, is saved keep:false, and isn't checked again", async (t) => {
  const s = setup(t, { offGenre: ["UCnew2", "UCkeep"] });
  const state = s.store.runState("2026-11-28");
  await run(state, s.deps);
  // The fit check saw the new channels and the kept one (backfill), never my chosen channel or my own.
  const sent = s.fitCalls[0] ?? "";
  assert.ok(sent.includes("UCnew2-") && sent.includes("UCkeep-") && sent.includes("UCnew1-"));
  assert.ok(!sent.includes("UCcfg-") && !sent.includes("UCme-"));
  assert.ok(sent.includes("It is NOT: phone unboxings"));
  assert.deepEqual((state.outliers as Outlier[]).map((o) => o.title), ["Five times", "Three times"]); // "Four times" was UCnew2's
  const d = new Map(s.store.discoveredChannels.get().map((c) => [c.channelId, c]));
  assert.equal(d.get("UCkeep")?.keep, false);
  assert.equal(d.get("UCkeep")?.fit?.share, 0);
  assert.equal(d.get("UCnew2")?.keep, false);
  assert.match(state.log.at(-1) ?? "", /2 channels off-genre/);

  // Next run: the off-genre ones aren't read at all, and nothing is checked again.
  s.scanned.length = 0;
  s.fitCalls.length = 0;
  await run(s.store.runState("2026-11-28"), s.deps);
  assert.ok(!s.scanned.includes("UCkeep") && !s.scanned.includes("UCnew2"), s.scanned.join(","));
  assert.ok(!(s.fitCalls[0] ?? "").includes("UCnew1-")); // already checked against this genre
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

test("a new channel whose fit can't be told is kept without a fit and checked again next run", async (t) => {
  const s = setup(t);
  // Claude labels none of UCnew2's titles this time.
  const ask = s.deps.ask;
  const silent = (async (text: string, schema: never, opts?: never) => {
    const r = (await ask(text, schema, opts)) as { data: unknown; usage: unknown };
    if (schema !== titleFitSchema) return r;
    const data = r.data as { labels: { id: string; fits: boolean }[] };
    return { ...r, data: { labels: data.labels.filter((l) => !l.id.startsWith("UCnew2-")) } };
  }) as typeof ask;
  await run(s.store.runState("2026-11-28"), { ...s.deps, ask: silent });
  const first = s.store.discoveredChannels.get().find((d) => d.channelId === "UCnew2");
  assert.equal(first?.keep, true); // not dropped for good
  assert.equal(first?.fit, undefined);

  // Next run (Claude labels it now): it's read again and checked against the genre.
  s.scanned.length = 0;
  s.fitCalls.length = 0;
  await run(s.store.runState("2026-11-28"), s.deps);
  assert.ok(s.scanned.includes("UCnew2"));
  assert.ok((s.fitCalls[0] ?? "").includes("UCnew2-"));
  const second = s.store.discoveredChannels.get().find((d) => d.channelId === "UCnew2");
  assert.equal(second?.keep, true);
  assert.equal(second?.fit?.share, 1);
});

test("with my topic: it's searched first and its outliers lead the list", async (t) => {
  const s = setup(t);
  const state = s.store.runState("2026-11-28");
  state.requestedTopic = "phone heat";
  await run(state, s.deps);
  assert.deepEqual(s.searched.slice(0, 2), ["phone heat", "phone heat explained"]);
  const outliers = state.outliers as Outlier[];
  assert.equal(outliers[0]?.fromTopic, true); // UCnew2's 9,000-view hit against its normal of 200
  assert.equal(outliers[0]?.multiple, 45);
  assert.match(state.log.at(-1) ?? "", /for your topic/);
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

test("only recent Shorts can be outliers; older ones still count towards the channel's normal", async (t) => {
  const s = setup(t);
  const state = s.store.runState("2026-11-28");
  const old = { ...video("UCcfg", 50_000, "Old viral hit"), publishedAt: "2025-01-01T00:00:00Z" };
  const deps = { ...s.deps, yt: { ...s.deps.yt, lastShorts: async (p: string, k: number, max?: number) => [...(await s.deps.yt.lastShorts(p, k, max ?? 180)), ...(p === "UUUCcfg" ? [old] : [])] } };
  await run(state, deps);
  assert.ok(!(state.outliers as Outlier[]).some((o) => o.title === "Old viral hit"));
  assert.ok((state.outliers as Outlier[]).some((o) => o.title === "Five times"));
});
