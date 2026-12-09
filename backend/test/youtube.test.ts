import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { writeJSON } from "../src/lib/store.ts";
import { cachePath, createUploader, createYouTube, isShort, parseDuration, quotaLimit, unitsUsed, YouTubeKeyMissing } from "../src/lib/youtube.ts";
import { uploadRoom } from "../src/api/server.ts";

const FIXTURES = join(import.meta.dirname, "fixtures", "youtube");
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));
const KEY = "test-key-SECRET";

/** A fake videos.list item, for ids the fixtures don't cover. */
const fakeVideo = (id: string) => ({
  id,
  snippet: { publishedAt: "2026-11-01T00:00:00Z", channelId: "UCx", title: `Video ${id}`, channelTitle: "X" },
  contentDetails: { duration: "PT30S" },
  statistics: { viewCount: "100" },
});

type Route = (endpoint: string, params: URLSearchParams) => { status?: number; body: unknown };

/** A YouTube client over a temp data folder and a fake fetch that answers with fixtures. */
function setup(t: TestContext, route: Route, opts: { key?: string; day?: string; limit?: number } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "shorts-yt-"));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const calls: { endpoint: string; params: URLSearchParams }[] = [];
  let day = opts.day ?? "2026-11-28";
  const fakeFetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    const endpoint = url.pathname.split("/").at(-1) ?? "";
    calls.push({ endpoint, params: url.searchParams });
    const { status = 200, body } = route(endpoint, url.searchParams);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const yt = createYouTube({
    dataDir,
    apiKey: () => ("key" in opts ? opts.key : KEY),
    today: () => day,
    fetch: fakeFetch,
    ...(opts.limit ? { limit: () => opts.limit! } : {}),
  });
  return { yt, calls, dataDir, setDay: (d: string) => (day = d) };
}

const defaultRoute: Route = (endpoint, params) => {
  if (endpoint === "channels") return { body: fixture(params.get("forHandle") === "@nobody" ? "channels-empty" : "channels-handle") };
  if (endpoint === "playlistItems") return { body: fixture(params.get("pageToken") === "PAGE2" ? "playlist-page2" : "playlist-page1") };
  if (endpoint === "search") return { body: fixture("search") };
  if (endpoint === "videos") {
    const ids = params.get("id")?.split(",") ?? [];
    if (ids.includes("short000001")) return { body: fixture("videos-search") };
    return { body: { items: ids.filter((id) => !id.startsWith("gone")).map(fakeVideo) } };
  }
  return { status: 404, body: {} };
};

test("parseDuration reads ISO 8601 durations", () => {
  const cases: [string, number | null][] = [
    ["PT59S", 59], ["PT1M", 60], ["PT1M5S", 65], ["PT1H2M3S", 3723], ["P1DT1S", 86_401],
    ["PT0.5S", 0.5], ["P0D", 0], ["", null], ["P", null], ["PT", null], ["1:30", null], ["PT5X", null],
  ];
  for (const [iso, seconds] of cases) assert.equal(parseDuration(iso), seconds, iso);
});

test("isShort: up to maxSeconds, never zero or unknown", () => {
  assert.equal(isShort({ seconds: 180 }, 180), true);
  assert.equal(isShort({ seconds: 181 }, 180), false);
  assert.equal(isShort({ seconds: 0 }, 180), false); // live streams and premieres report P0D
  assert.equal(isShort({ seconds: null }, 180), false);
});

test("channelByHandle adds the @, reads the channel, and returns null for none", async (t) => {
  const s = setup(t, defaultRoute);
  assert.deepEqual(await s.yt.channelByHandle("fixturetech"), {
    id: "UCfixture000000000000001",
    title: "Fixture Tech",
    handle: "@fixturetech",
    uploadsPlaylistId: "UUfixture000000000000001",
    subscribers: 4200,
    videoCount: 57,
  });
  assert.equal(s.calls[0]?.params.get("forHandle"), "@fixturetech");
  assert.equal(await s.yt.channelByHandle("@nobody"), null);
  assert.equal(await s.yt.uploadsPlaylist("UCfixture000000000000001"), "UUfixture000000000000001");
});

test("lastUploads pages until it has n ids, and stops when pages run out", async (t) => {
  const s = setup(t, defaultRoute);
  assert.deepEqual(await s.yt.lastUploads("UUx", 3), ["vid00000001", "vid00000002", "vid00000003"]);
  assert.deepEqual(s.calls.map((c) => c.params.get("pageToken")), [null, "PAGE2"]);
  assert.deepEqual(await s.yt.lastUploads("UUx", 1), ["vid00000001"]); // page 1 again, from the cache
  assert.equal((await s.yt.lastUploads("UUx", 99)).length, 4);
});

test("lastUploads of a channel with no uploads playlist is empty", async (t) => {
  const s = setup(t, () => ({ status: 404, body: { error: { message: "playlistNotFound", errors: [] } } }));
  assert.deepEqual(await s.yt.lastUploads("UUnone", 10), []);
});

test("videoStats batches 50 ids per call, keeps order, drops duplicates and missing videos", async (t) => {
  const s = setup(t, defaultRoute);
  const ids = Array.from({ length: 120 }, (_, i) => `v${String(i).padStart(3, "0")}`);
  const videos = await s.yt.videoStats([...ids, "v001", "gone1"]);
  assert.deepEqual(s.calls.map((c) => c.params.get("id")?.split(",").length), [50, 50, 21]);
  assert.deepEqual(videos.map((v) => v.id), ids);
  assert.deepEqual(videos[0], {
    id: "v000", url: "https://www.youtube.com/shorts/v000", title: "Video v000", channelId: "UCx", channelTitle: "X",
    publishedAt: "2026-11-01T00:00:00Z", seconds: 30, views: 100, likes: null, comments: null,
  });
});

test("lastShorts reads 50 more uploads at a time until it has n Shorts", async (t) => {
  // 3 pages of 50 uploads; only every 5th upload is a Short (10 per page).
  const route: Route = (endpoint, params) => {
    if (endpoint === "playlistItems") {
      const page = Number(params.get("pageToken") ?? 0);
      const items = Array.from({ length: 50 }, (_, i) => {
        const n = page * 50 + i;
        return { contentDetails: { videoId: n % 5 === 0 ? `S${n}` : `L${n}` } };
      });
      return { body: { items, ...(page < 2 ? { nextPageToken: String(page + 1) } : {}) } };
    }
    const ids = params.get("id")?.split(",") ?? [];
    return { body: { items: ids.map((id) => ({ ...fakeVideo(id), contentDetails: { duration: id.startsWith("S") ? "PT40S" : "PT12M" } })) } };
  };

  const s = setup(t, route);
  const shorts = await s.yt.lastShorts("UUx", 15, 180);
  assert.deepEqual(shorts.map((v) => v.id).slice(0, 3), ["S0", "S5", "S10"]);
  assert.equal(shorts.length, 15);
  assert.equal(s.calls.filter((c) => c.endpoint === "playlistItems").length, 2); // stopped after 100 uploads

  const all = await s.yt.lastShorts("UUx", 99, 180);
  assert.equal(all.length, 30); // the playlist ran out after 150 uploads
  const capped = setup(t, route);
  assert.equal((await capped.yt.lastShorts("UUx", 99, 180, 100)).length, 20); // gave up at maxScan
});

test("search for Shorts asks for short videos and keeps only those up to maxSeconds", async (t) => {
  const s = setup(t, defaultRoute);
  const found = await s.yt.search("why phones get hot", { shorts: true, maxSeconds: 180 });
  assert.deepEqual(found.map((v) => [v.id, v.seconds, v.views]), [["short000001", 48, 880000], ["short000002", 60, 15000]]);
  const params = s.calls[0]?.params;
  assert.deepEqual([params?.get("q"), params?.get("type"), params?.get("videoDuration")], ["why phones get hot", "video", "short"]);
  assert.equal(s.yt.unitsUsedToday(), 101); // search 100 + videos 1
});

test("the same request on the same day comes from the cache; a new day fetches again", async (t) => {
  const s = setup(t, defaultRoute);
  await s.yt.search("gps", { shorts: true });
  await s.yt.search("gps", { shorts: true });
  await s.yt.videoStats(["short000002", "short000001", "long0000001"].toSorted().toReversed()); // same ids, other order
  assert.deepEqual(s.calls.map((c) => c.endpoint), ["search", "videos", "videos"]);
  assert.equal(s.yt.unitsUsedToday(), 102);

  s.setDay("2026-11-29");
  assert.equal(s.yt.unitsUsedToday(), 0);
  await s.yt.search("gps", { shorts: true });
  assert.equal(s.calls.length, 5);
  assert.equal(s.yt.unitsUsedToday(), 101);
});

test("the API key is sent but never stored in the cache", async (t) => {
  const s = setup(t, defaultRoute);
  await s.yt.channelByHandle("@fixturetech");
  assert.equal(s.calls[0]?.params.get("key"), KEY);
  const cache = readFileSync(cachePath(s.dataDir, "2026-11-28"), "utf8");
  assert.ok(cache.includes("forHandle=%40fixturetech") && !cache.includes(KEY));
});

test("a missing key throws YouTubeKeyMissing before any request; cached answers still work", async (t) => {
  const s = setup(t, defaultRoute, { key: undefined });
  assert.equal(s.yt.hasKey(), false);
  await assert.rejects(s.yt.search("gps"), (e: unknown) => e instanceof YouTubeKeyMissing && /add YT_API_KEY to \.env/.test(e.message));
  assert.equal(s.calls.length, 0);
  assert.equal(s.yt.unitsUsedToday(), 0);
});

test("API errors become actionable messages and still count quota", async (t) => {
  const quota = setup(t, () => ({ status: 403, body: fixture("error-quota") }));
  await assert.rejects(quota.yt.channelByHandle("@a"), /quota for today is used up/);
  assert.equal(quota.yt.unitsUsedToday(), 1);

  const badKey = setup(t, () => ({ status: 400, body: fixture("error-key") }));
  await assert.rejects(badKey.yt.channelByHandle("@a"), (e: unknown) =>
    e instanceof Error && /YT_API_KEY is not valid/.test(e.message) && !e.message.includes(KEY));
});

test("the quota guard refuses a call that would pass 10,000 units today", async (t) => {
  const s = setup(t, defaultRoute);
  writeJSON(cachePath(s.dataDir, "2026-11-28"), { units: 9_898, responses: {} });
  await s.yt.search("q", { shorts: false }); // 100 + 1
  assert.equal(s.yt.unitsUsedToday(), 9_999);
  const before = s.calls.length;
  await assert.rejects(s.yt.search("one more"), /quota guard: 9999 of 10000/);
  assert.equal(s.calls.length, before);
  await s.yt.channelByHandle("@fixturetech"); // 1 unit still fits
  assert.equal(s.yt.unitsUsedToday(), 10_000);
});

test("E19: each user's share of the site's shared app; the owner and own-app users get the whole 10,000", () => {
  const shared = { SHORTS_YT_APP: "shared", SHORTS_YT_KEY: "shared", SHORTS_OWNER: "0" };
  assert.equal(quotaLimit(shared, "read"), 3000);
  assert.equal(quotaLimit(shared, "write"), 3000);
  assert.equal(quotaLimit({ ...shared, YT_SHARED_UNITS_PER_USER: "5000" }, "write"), 5000);
  assert.equal(quotaLimit({ ...shared, YT_SHARED_UNITS_PER_USER: "99999" }, "write"), 10_000);
  assert.equal(quotaLimit({ ...shared, YT_SHARED_UNITS_PER_USER: "nope" }, "write"), 3000);
  assert.equal(quotaLimit({ ...shared, SHORTS_OWNER: "1" }, "write"), 10_000);
  assert.equal(quotaLimit({ SHORTS_YT_APP: "own", SHORTS_OWNER: "0" }, "write"), 10_000);
  assert.equal(quotaLimit({ SHORTS_YT_APP: "own", SHORTS_YT_KEY: "shared", SHORTS_OWNER: "0" }, "read"), 3000); // their app, the site's key
});

test("E19: over the share, reads stop with a plain message and no call", async (t) => {
  const s = setup(t, defaultRoute, { limit: 3000 });
  writeJSON(cachePath(s.dataDir, "2026-11-28"), { units: 2_950, responses: {} });
  await assert.rejects(s.yt.search("q"), /Today's share of YouTube is used up \(2950 of 3000 units; search costs 100\).*Advanced/);
  assert.equal(s.calls.length, 0);
});

test("E19: uploads and thumbnails count into the user's day; over the share no upload starts; Generate checks first", async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), "shorts-yt-"));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const calls: string[] = [];
  const f = (async (url: string | URL) => {
    calls.push(String(url));
    if (String(url).includes("uploadType=resumable")) return new Response(null, { status: 200, headers: { location: "https://upload.example/s" } });
    if (String(url) === "https://upload.example/s") return new Response(JSON.stringify({ id: "vid12345678" }), { status: 200 });
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  const day = "2026-11-28";
  const up = createUploader({ accessToken: async () => "AT", fetch: f, readFile: async () => new Uint8Array([1]), units: { dataDir, today: () => day, limit: () => 3000 } });
  const v = { file: "x.mp4", title: "T", description: "D", tags: [], publishAt: null, madeForKids: false, syntheticMedia: true };
  await up.upload(v);
  await up.setThumbnail("vid12345678", "c.jpg");
  assert.equal(unitsUsed(dataDir, day), 1650);
  const c = { env: { SHORTS_YT_APP: "shared", SHORTS_OWNER: "0" }, store: { dataDir, today: () => day } };
  assert.match(uploadRoom(c) ?? "", /share of YouTube is used up \(1650 of 3000 units; an upload costs 1600\)/);
  assert.equal(uploadRoom({ ...c, env: { SHORTS_YT_APP: "own", SHORTS_OWNER: "0" } }), null);
  const before = calls.length;
  await assert.rejects(up.upload(v), /share of YouTube is used up/);
  assert.equal(calls.length, before, "no upload started");
});
