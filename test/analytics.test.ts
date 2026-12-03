import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { baseline, classify, dueDay, judgeAll, snapshotAll, verdictLine, verdictSnapshot, type AnalyticsDeps } from "../src/agents/analytics.ts";
import { cfg, createStore } from "../src/lib/store.ts";
import { parseReport, type Analytics, type Video } from "../src/lib/youtube.ts";

const POST = "2026-12-01T13:30:00.000Z";
const at = (days: number, hours = 0) => new Date(Date.parse(POST) + days * 86_400_000 + hours * 3_600_000);
const DAYS = [1, 3, 7, 30];

test("dueDay: the latest passed check without a snapshot; missed ones aren't back-filled", () => {
  assert.equal(dueDay(POST, at(0, 23), DAYS, []), null);
  assert.equal(dueDay(POST, at(1), DAYS, []), 1);
  assert.equal(dueDay(POST, at(2), DAYS, [1]), null);
  assert.equal(dueDay(POST, at(3, 1), DAYS, [1]), 3);
  assert.equal(dueDay(POST, at(8), DAYS, [1]), 7); // day 3 missed: skipped
  assert.equal(dueDay(POST, at(9), DAYS, [1, 7]), null);
  assert.equal(dueDay(POST, at(40), DAYS, [1, 3, 7, 30]), null);
});

test("parseReport maps columns to metrics; no rows = no data yet", () => {
  assert.deepEqual(
    parseReport({ columnHeaders: [{ name: "views" }, { name: "shares" }, { name: "averageViewPercentage" }], rows: [[1200, 14, 81.5]] }),
    { views: 1200, shares: 14, averageViewPercentage: 81.5 },
  );
  assert.equal(parseReport({ columnHeaders: [{ name: "views" }], rows: [] }), null);
});

function setup(t: TestContext, opts: { yt?: boolean; analytics?: Analytics | null } = {}) {
  const root = mkdtempSync(join(tmpdir(), "shorts-analytics-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root);
  const archive = join(root, "archive", "2026", "e03-x");
  mkdirSync(archive, { recursive: true });
  writeFileSync(join(archive, "stats.json"), "{}\n");
  store.posted.set([
    { episode: "e03", title: "T", youtubeId: "vid03aaaaaa", postAt: POST, archive },
    { episode: "e04", title: "U" }, // pack not uploaded yet
  ]);
  let now = at(1, 2);
  const calls: string[] = [];
  const yt = {
    videoStats: async (ids: string[]) => (calls.push(`public ${ids.join(",")}`), ids.map((id) => ({ id, views: 500, likes: 20, comments: 3 }) as Video)),
  };
  const deps: AnalyticsDeps = { store: { cfg, posted: store.posted }, yt: opts.yt === false ? null : yt, analytics: opts.analytics ?? null, now: () => now };
  return { store, deps, archive, calls, setNow: (d: Date) => (now = d) };
}

test("without a login: public counts, appended to posted.json and the archive, never overwritten", async (t) => {
  const s = setup(t);
  assert.deepEqual(await snapshotAll(s.deps), ["analytics: e03 day 1: 500 views (public counts only)"]);
  assert.deepEqual(await snapshotAll(s.deps), []); // nothing due again
  s.setNow(at(3, 1));
  await snapshotAll(s.deps);
  const stats = s.store.posted.get()[0]?.stats ?? [];
  assert.deepEqual(stats.map((x) => [x.day, x.views, x.likes, x.source]), [[1, 500, 20, "public"], [3, 500, 20, "public"]]);
  const file = JSON.parse(readFileSync(join(s.archive, "stats.json"), "utf8"));
  assert.deepEqual([file.youtubeId, file.snapshots.map((x: { day: number }) => x.day)], ["vid03aaaaaa", [1, 3]]);
  assert.deepEqual(s.calls, ["public vid03aaaaaa", "public vid03aaaaaa"]);
});

test("with a login: Analytics metrics, views from the public count", async (t) => {
  const asked: string[] = [];
  const analytics = { video: async (id: string, from: string, to: string) => (asked.push(`${id} ${from} ${to}`), { views: 480, shares: 9, likes: 21, subscribersGained: 4, averageViewPercentage: 77.2 }) } as Analytics;
  const s = setup(t, { analytics });
  await snapshotAll(s.deps);
  const snap = s.store.posted.get()[0]?.stats?.[0];
  assert.deepEqual([snap?.views, snap?.shares, snap?.subscribersGained, snap?.averageViewPercentage, snap?.source], [500, 9, 4, 77.2, "analytics"]);
  assert.deepEqual(asked, ["vid03aaaaaa 2026-11-30 2026-12-02"]);
});

test("Analytics failing or empty falls back to public counts; no sources at all says so", async (t) => {
  const failing = { video: async () => { throw new Error("YouTube analytics failed (HTTP 403)"); } } as unknown as Analytics;
  const s = setup(t, { analytics: failing });
  const lines = await snapshotAll(s.deps);
  assert.match(lines[0] ?? "", /e03: YouTube analytics failed \(HTTP 403\); using public counts/);
  assert.equal(s.store.posted.get()[0]?.stats?.[0]?.source, "public");
  const none = setup(t, { yt: false });
  assert.deepEqual(await snapshotAll(none.deps), ["analytics: stats are due but there's no YT_API_KEY and no YouTube login"]);
});

// ---------- Verdicts ----------

const RULES = { verdictDay: 3, normalOverLast: 10, hitMultiple: 3, flopMultiple: 0.5 };
const day3 = (views: number) => [{ day: 3, at: "x", views, source: "public" as const }];

test("classify: the thresholds are inclusive", () => {
  assert.deepEqual([3, 2.99, 0.51, 0.5, null].map((m) => classify(m, RULES)), ["hit", "normal", "normal", "flop", "unknown"]);
});

test("verdictSnapshot: day 3, or the first check after it", () => {
  assert.equal(verdictSnapshot([{ day: 1, at: "", views: 1, source: "public" }, { day: 7, at: "", views: 9, source: "public" }], 3)?.views, 9);
  assert.equal(verdictSnapshot([{ day: 1, at: "", views: 1, source: "public" }], 3), undefined);
});

test("baseline: my last N other videos' day-3 views, newest first, excluding this one", () => {
  const posted = [
    { episode: "e01", title: "", postAt: "2026-11-01T00:00:00Z", stats: day3(100) },
    { episode: "e02", title: "", postAt: "2026-11-03T00:00:00Z", stats: day3(300) },
    { episode: "e03", title: "", postAt: "2026-11-05T00:00:00Z", stats: day3(200) },
    { episode: "e04", title: "", postAt: "2026-11-07T00:00:00Z", stats: day3(5000) }, // the one judged
  ];
  assert.deepEqual(baseline("e04", posted, null, RULES), { median: 200, basis: "day-3 views of my last 3 videos" });
  assert.equal(baseline("e04", posted, null, { ...RULES, normalOverLast: 2 }).median, null); // only 2 posted → no channel-stats either
});

test("baseline: fewer than 3 posted → channel-stats Shorts (without this video)", () => {
  const posted = [{ episode: "e01", title: "", youtubeId: "me1", postAt: "2026-11-01T00:00:00Z", stats: day3(900) }];
  const channel = { date: "2026-12-01", median: 1, shorts: [{ id: "me1", title: "", views: 900, multiple: null }, { id: "a", title: "", views: 100, multiple: null }, { id: "b", title: "", views: 300, multiple: null }] };
  assert.deepEqual(baseline("e01", posted, channel, RULES), { median: 200, basis: "views to date of my last 2 Shorts (channel-stats 2026-12-01)" });
  assert.deepEqual(baseline("e01", posted, null, RULES).median, null);
});

test("judgeAll: hit / flop / unknown, set once", (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-verdict-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const db = createStore(root);
  const store = { cfg, posted: db.posted, channelStats: db.channelStats };
  store.channelStats.set({ date: "2026-12-01", median: 200, shorts: [100, 200, 300].map((v, i) => ({ id: `s${i}`, title: "", views: v, multiple: null })) });
  store.posted.set([
    { episode: "e05", title: "", postAt: "2026-12-01T00:00:00Z", stats: day3(700) },
    { episode: "e06", title: "", postAt: "2026-12-02T00:00:00Z", stats: day3(90) },
    { episode: "e07", title: "", postAt: "2026-12-03T00:00:00Z", stats: [{ day: 1, at: "", views: 5, source: "public" }] },
  ]);
  const out = judgeAll(store, new Date("2026-12-06T00:00:00Z"));
  assert.deepEqual(out.map((o) => [o.episode, o.verdict.kind, o.verdict.multiple]), [["e05", "hit", 3.5], ["e06", "flop", 0.45]]);
  assert.equal(verdictLine("e05", out[0]!.verdict), "e05 day-3: hit (3.5× my normal of 200 views)");
  assert.deepEqual(judgeAll(store, new Date()), []); // once
  store.channelStats.set(null);
  store.posted.set([{ episode: "e09", title: "", postAt: "2026-12-01T00:00:00Z", stats: day3(10) }]);
  const unknown = judgeAll(store, new Date())[0]!.verdict;
  assert.equal(verdictLine("e09", unknown), "e09 day-3: unknown (no history to compare with yet)");
});
