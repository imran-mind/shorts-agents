import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "../src/api/types.ts";
import { instagramNumbers, xNumbers, youtubeNumbers } from "../src/lib/numberreaders.ts";
import { collectNumbers, NONE, type NumberRecord } from "../src/lib/numbers.ts";
import { memoryPosts, newPost, postCreateSchema } from "../src/lib/posts.ts";

const token = async () => "t";
const answer = (body: (url: string) => [number, unknown]) => (async (url: string | URL) => { const [status, b] = body(String(url)); return Response.json(b, { status }); }) as typeof fetch;

test("each platform's answer, a missing number, a deleted post, ended access", async () => {
  const yt = youtubeNumbers(token, answer(() => [200, { items: [{ statistics: { viewCount: "7", commentCount: "0" } }] }]));
  assert.deepEqual(await yt("u", "a"), { views: 7, likes: null, comments: 0 });
  assert.deepEqual(await youtubeNumbers(token, answer(() => [200, { items: [] }]))("u", "a"), NONE);
  const ig = instagramNumbers(token, answer((u) => (u.includes("insights") ? [403, {}] : [200, { like_count: 3, comments_count: 1 }])));
  assert.deepEqual(await ig("u", "1"), { views: null, likes: 3, comments: 1 });
  const x = xNumbers(token, answer(() => [200, { data: { public_metrics: { impression_count: 9, like_count: 2, reply_count: 1 } } }]));
  assert.deepEqual(await x("u", "1"), { views: 9, likes: 2, comments: 1 });
  await assert.rejects(youtubeNumbers(token, answer(() => [401, {}]))("u", "a"), /401/);
  await assert.rejects(youtubeNumbers(async () => null)("u", "a"), /not connected/);
});

test("a day later, once a day; one platform failing does not stop the others", async () => {
  const store = memoryPosts();
  const at = "2030-01-01T10:00:00.000Z";
  const post: AppPost = { ...newPost(postCreateSchema.parse({ kind: "video", media: ["a.mp4"], platforms: ["youtube", "x"], title: "T" }), new Date(at)), status: "posted", deliveries: [{ platform: "x", state: "posted", url: "https://x.com/i/status/1", at }, { platform: "youtube", state: "posted", url: "https://youtu.be/ab-c", at }] };
  await store.put("u", "posts", post, 0);
  const asked: string[] = [];
  const readers = { x: async () => Promise.reject(new Error("HTTP 429")), youtube: async (_u: string, ref: string) => (asked.push(ref), { views: 4, likes: null, comments: 0 }) };
  await collectNumbers(store, ["u"], readers, new Date("2030-01-01T20:00:00Z"));
  assert.deepEqual(asked, []);
  const later = new Date("2030-01-02T12:00:00Z");
  const lines = await collectNumbers(store, ["u"], readers, later);
  await collectNumbers(store, ["u"], readers, later);
  assert.deepEqual(asked, ["ab-c"]);
  assert.match(lines[0]!, /x failed/);
  const d = (await store.get<AppPost>("u", "posts", post.id))!.deliveries[1]!;
  assert.deepEqual([d.views, d.likes, d.comments], [4, undefined, 0]);
  assert.equal((await store.list<NumberRecord>("u", "numbers")).length, 1);
});
