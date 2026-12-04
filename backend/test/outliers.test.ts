import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  applyTopicLabels, dropMadeTopics, findOutliers, outlierLines, rankOutliers, run, type ResearchDeps,
} from "../src/agents/research.ts";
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

/** `offTopic` titles get labelled off-topic by the fake Claude; `unlabelled` titles get no label. */
function setup(t: TestContext, { key = true, offTopic = [] as string[], unlabelled = [] as string[] } = {}) {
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
  const asked: { prompt: string; model?: string }[] = [];
  const titleOf = new Map(Object.values(channels).flatMap((c) => c.shorts.map((v) => [v.id, v.title] as const)));
  const fakeAsk = (async (text: string, schema: { parse(v: unknown): unknown }, opts?: { model?: string }) => {
    asked.push({ prompt: text, model: opts?.model });
    const ids = [...text.matchAll(/^(\S+) \| /gm)].map((m) => m[1] ?? "");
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
      search: async (q) => {
        searched.push(q);
        // Hits from my channel and a known one are ignored; new channels rank by their best hit.
        return [video("UCme", 1), video("UCkeep", 1), video("UCnew1", 5000), video("UCnew2", 9000), video("UCnew3", 100)].map(
          (v) => ({ ...v, channelTitle: channels[v.channelId]?.title ?? "" }),
        );
      },
    },
    ask: fakeAsk,
  };
  return { deps, store, scanned, searched, asked };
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
  assert.ok(lines.some((l) => /^▸ \d+ Shorts, best ".*" 9k views$/.test(l)), lines.join("|"));
  assert.ok(lines.some((l) => l.startsWith("★ outlier \"Five times\" ") && l.endsWith("(5.0×)")), lines.join("|"));
  assert.ok(lines.some((l) => l.includes("too small to compare")));
  assert.ok(lines.includes("· skipped 1 outlier on topics I've already made"));
  assert.ok(!state.log.some((l) => l.includes("🔎")));

  assert.deepEqual(s.searched, ["phone heat"]); // the "..." placeholder is skipped
  assert.deepEqual(s.scanned.toSorted(), ["UCcfg", "UCkeep", "UCme", "UCnew1", "UCnew2"]); // no UCdrop, no UCnew3 (maxDiscover 2)
  assert.deepEqual(
    (state.outliers as Outlier[]).map((o) => [o.title, o.multiple, o.channelNormal]),
    [["Five times", 5, 100], ["Four times", 4, 200], ["Three times", 3, 100]],
  ); // "Why your phone gets hot" (9×) is a topic I've made; UCnew1's median 20 is too low

  const discovered = s.store.discoveredChannels.get();
  assert.deepEqual(discovered.slice(2).map((d) => [d.channelId, d.keep, d.median, d.found]), [
    ["UCnew2", true, 200, "2026-11-28"],
    ["UCnew1", false, 20, "2026-11-28"],
  ]);
  assert.match(discovered[2]?.why ?? "", /^search "phone heat": ".*" \(9,000 views\)$/);
  assert.equal(s.store.channelStats.get()?.median, 100); // my channel was measured first
  assert.match(state.log.at(-1) ?? "", /3 outliers from 4 channels \(2 new, 1 under a median of 50, 1 already made, 0 off-topic\)/);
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
  assert.match(state.log.at(-1) ?? "", /no YT_API_KEY in \.env, so no outliers today/);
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
  assert.equal(s.asked[0]?.model, "sonnet"); // config.models.research
  assert.ok(sent.includes(`Channel: ${cfg().channel}`)); // the channel profile is in the prompt
  for (const title of ["Five times", "Four times", "Three times"]) assert.ok(sent.includes(` | ${title}\n`) || sent.endsWith(` | ${title}`), title);
  assert.ok(!sent.includes("Why your phone gets hot")); // made topics are dropped before the call

  assert.deepEqual((state.outliers as Outlier[]).map((o) => o.title), ["Five times", "Three times"]);
  assert.deepEqual((state.offTopic as { title: string; note: string }[]).map((o) => [o.title, o.note]), [["Four times", "fake note"]]);
  assert.deepEqual([state.costUsd, state.costs], [0.02, [{ step: "research", usd: 0.02, ms: 500 }]]);
  assert.match(state.log.at(-1) ?? "", /2 outliers .* 1 off-topic\)/);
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
