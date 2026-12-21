// Instagram Reel publishing (#126) with a mocked Graph API: the success path, container errors, the daily limit,
// resuming a container, never posting twice, and the per-video lock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { publishReel, withPublishLock, type IgPublishState } from "../src/lib/instagramPublish.ts";
import type { IgConnection } from "../src/lib/igconnect.ts";

const conn: IgConnection = { igUserId: "17", username: "maker", accountType: "BUSINESS", avatar: null, token: "tok", expiresAt: "2099-01-01T00:00:00Z", connectedAt: "2026-12-01T00:00:00Z" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const sleep = async () => {};

/** A fake Graph API: each rule answers the first request whose "METHOD path" contains its key. */
function graph(rules: Record<string, Response[] | Response>) {
  const calls: string[] = [];
  const queue = Object.fromEntries(Object.entries(rules).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]));
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${String(input).replace("https://graph.instagram.com/v23.0/", "")}`;
    calls.push(key);
    const bare = key.split("?")[0]!;
    const k = Object.keys(queue).find((r) => bare === r || (r.startsWith("/") && bare.endsWith(r)));
    if (!k) throw new Error(`unexpected ${key}`);
    const q = queue[k]!;
    return q.length > 1 ? q.shift()! : q[0]!;
  }) as typeof fetch;
  return { f, calls };
}

test("a Reel goes container → FINISHED → publish, with its permalink", async () => {
  const { f, calls } = graph({
    "/content_publishing_limit": json({ data: [{ quota_usage: 3, config: { quota_total: 100 } }] }),
    "POST 17/media": json({ id: "c1" }),
    "GET c1": json({ status_code: "FINISHED" }),
    "POST 17/media_publish": json({ id: "m1" }),
    "GET m1": json({ permalink: "https://www.instagram.com/reel/abc/" }),
  });
  const r = await publishReel({ connection: conn, videoUrl: "https://x/v.mp4", caption: "hi", isAiGenerated: true, deps: { fetch: f, sleep } });
  assert.equal(r.status, "published");
  assert.equal(r.mediaId, "m1");
  assert.equal(r.permalink, "https://www.instagram.com/reel/abc/");
  assert.ok(calls.includes("POST 17/media"));
});

test("a published video is never posted again", async () => {
  const prior: IgPublishState = { status: "published", mediaId: "m1", permalink: "p", attempts: 1, at: "t" };
  const { f, calls } = graph({});
  const r = await publishReel({ connection: conn, videoUrl: "u", caption: "c", isAiGenerated: false, prior, deps: { fetch: f, sleep } });
  assert.equal(r, prior);
  assert.equal(calls.length, 0);
});

test("a container that's still processing is resumed, not made again", async () => {
  const prior: IgPublishState = { status: "publishing", containerId: "c9", attempts: 1, at: "t" };
  const { f, calls } = graph({
    "/content_publishing_limit": json({ data: [{ quota_usage: 0, config: { quota_total: 100 } }] }),
    "GET c9": json({ status_code: "FINISHED" }),
    "POST 17/media_publish": json({ id: "m2" }),
    "GET m2": json({ permalink: "p2" }),
  });
  const r = await publishReel({ connection: conn, videoUrl: "u", caption: "c", isAiGenerated: false, prior, deps: { fetch: f, sleep } });
  assert.equal(r.status, "published");
  assert.equal(calls.filter((c) => c === "POST 17/media").length, 0);
});

test("a container Instagram rejects is a permanent failure with a readable reason", async () => {
  const { f } = graph({
    "/content_publishing_limit": json({ data: [{ quota_usage: 0, config: { quota_total: 100 } }] }),
    "POST 17/media": json({ id: "c2" }),
    "GET c2": json({ status_code: "ERROR", status: "Unsupported codec" }),
  });
  const r = await publishReel({ connection: conn, videoUrl: "u", caption: "c", isAiGenerated: false, deps: { fetch: f, sleep } });
  assert.equal(r.status, "failed");
  assert.equal(r.retryable, false);
  assert.match(r.error ?? "", /Unsupported codec/);
  assert.equal(r.containerId, "c2"); // kept, so nothing is posted twice
});

test("the daily limit is checked before a container is made, and the failure can be retried", async () => {
  const { f, calls } = graph({ "/content_publishing_limit": json({ data: [{ quota_usage: 100, config: { quota_total: 100 } }] }) });
  const r = await publishReel({ connection: conn, videoUrl: "u", caption: "c", isAiGenerated: false, deps: { fetch: f, sleep } });
  assert.equal(r.status, "failed");
  assert.equal(r.retryable, true);
  assert.match(r.error ?? "", /daily limit/);
  assert.ok(!calls.some((c) => c === "POST 17/media"));
});

test("a server error is retryable; a slow container times out as retryable", async () => {
  const down = graph({ "/content_publishing_limit": json({ error: { message: "down" } }, 503) });
  const r1 = await publishReel({ connection: conn, videoUrl: "u", caption: "c", isAiGenerated: false, deps: { fetch: down.f, sleep } });
  assert.equal(r1.retryable, true);

  const slow = graph({
    "/content_publishing_limit": json({ data: [{ quota_usage: 0, config: { quota_total: 100 } }] }),
    "POST 17/media": json({ id: "c3" }),
    "GET c3": json({ status_code: "IN_PROGRESS" }),
  });
  const r2 = await publishReel({ connection: conn, videoUrl: "u", caption: "c", isAiGenerated: false, deps: { fetch: slow.f, sleep } });
  assert.equal(r2.status, "failed");
  assert.equal(r2.retryable, true);
  assert.equal(r2.containerId, "c3");
});

test("a second publish of the same video waits for the first", async () => {
  let release!: () => void;
  const first = withPublishLock("k", () => new Promise<string>((r) => (release = () => r("done"))));
  assert.equal(await withPublishLock("k", async () => "second"), null);
  release();
  assert.equal(await first, "done");
  assert.equal(await withPublishLock("k", async () => "third"), "third");
});
