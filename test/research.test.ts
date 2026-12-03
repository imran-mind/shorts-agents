import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { measureMyChannel, type MyChannelDeps } from "../src/agents/research.ts";
import { cfg, createStore } from "../src/lib/store.ts";
import type { Video } from "../src/lib/youtube.ts";

const short = (i: number, views: number): Video => ({
  id: `s${i}`, url: `https://www.youtube.com/shorts/s${i}`, title: `Short ${i}`, channelId: "UCme", channelTitle: "Me",
  publishedAt: `2026-11-${String(28 - i).padStart(2, "0")}T12:00:00Z`, seconds: 50, views, likes: null, comments: null,
});

/** A temp store whose config has `handle`, and a fake YouTube with `shorts` (newest first). */
function setup(t: TestContext, shorts: Video[], handle = "@me") {
  const root = mkdtempSync(join(tmpdir(), "shorts-research-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const real = createStore(root, () => new Date(2026, 10, 28, 9));
  const config = { ...cfg(), handle };
  const asked: { handle?: string; n?: number; maxSeconds?: number } = {};
  const deps: MyChannelDeps = {
    store: { ...real, cfg: () => config },
    yt: {
      channelByHandle: async (h) => {
        asked.handle = h;
        return h === "@me"
          ? { id: "UCme", title: "Me", handle: "@me", uploadsPlaylistId: "UUme", subscribers: 10, videoCount: shorts.length }
          : null;
      },
      lastShorts: async (playlist, n, maxSeconds) => {
        Object.assign(asked, { n, maxSeconds });
        assert.equal(playlist, "UUme");
        return shorts.slice(0, n);
      },
    },
  };
  return { deps, store: real, asked };
}

test("my normal is the median of my newest 10 Shorts; 30 are listed with multiples", async (t) => {
  // Newest 10 have views 1000..10000 (median 5500); older ones are much bigger and must not count.
  const shorts = Array.from({ length: 35 }, (_, i) => short(i, i < 10 ? (i + 1) * 1000 : 1_000_000));
  const s = setup(t, shorts);
  const stats = await measureMyChannel(s.deps);

  assert.deepEqual(s.asked, { handle: "@me", n: 30, maxSeconds: 180 });
  assert.equal(stats.median, 5500);
  assert.equal(stats.basedOn, 10);
  assert.equal(stats.shorts.length, 30);
  assert.deepEqual(stats.shorts[0], { id: "s0", title: "Short 0", views: 1000, multiple: 0.18, publishedAt: "2026-11-28T12:00:00Z" });
  assert.equal(stats.shorts[29]?.multiple, 181.82);
  assert.deepEqual(s.store.channelStats.get(), { ...stats, date: "2026-11-28" });
});

test("fewer Shorts than 10: the median uses what there is", async (t) => {
  const stats = await measureMyChannel(setup(t, [short(0, 100), short(1, 300), short(2, 200)]).deps);
  assert.deepEqual([stats.median, stats.basedOn, stats.shorts.length], [200, 3, 3]);
});

test("a new channel with no Shorts saves median null", async (t) => {
  const s = setup(t, []);
  const stats = await measureMyChannel(s.deps);
  assert.deepEqual([stats.median, stats.basedOn, stats.shorts], [null, 0, []]);
  assert.equal(s.store.channelStats.get()?.median, null);
});

test("a placeholder or unknown handle says what to fix", async (t) => {
  await assert.rejects(measureMyChannel(setup(t, [], "@[HANDLE]").deps), /Set your channel handle in config\.json/);
  await assert.rejects(measureMyChannel(setup(t, [], "@someone").deps), /No YouTube channel has the handle @someone/);
});
