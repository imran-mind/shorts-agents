import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "../src/api/types.ts";
import { instagramSender } from "../src/lib/postinstagram.ts";
import { mediaLink, readMedia } from "../src/lib/postmedia.ts";
import { newPost, postCreateSchema } from "../src/lib/posts.ts";

const make = (kind: "video" | "image" | "carousel", extra: object = {}): AppPost => newPost(postCreateSchema.parse({ kind, platforms: ["instagram"], title: "T", text: { instagram: "About" }, ...extra }), new Date());

function ig(o: { status?: string; left?: number } = {}) {
  const forms: Record<string, string>[] = [];
  const fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("content_publishing_limit")) return Response.json({ data: [{ quota_usage: 100 - (o.left ?? 5), config: { quota_total: 100 } }] });
    if (u.includes("status_code")) return Response.json({ status_code: o.status ?? "FINISHED" });
    if (u.includes("permalink")) return Response.json({ permalink: "https://instagram.com/p/1" });
    forms.push(Object.fromEntries(init!.body as URLSearchParams));
    return Response.json({ id: `c${forms.length}` });
  }) as typeof globalThis.fetch;
  const sender = instagramSender(async () => ({ connection: { igUserId: "9", token: "t" } as never, link: (_p, n) => `https://site.test/${n}` }), { fetch, sleep: async () => {} });
  return { sender, forms };
}

test("a Reel, one photo and a carousel", async () => {
  const reel = ig();
  assert.deepEqual(await reel.sender.send("u", make("video", { media: ["a.mp4"] })), { ref: "c2", url: "https://instagram.com/p/1" });
  assert.deepEqual([reel.forms[0]!.media_type, reel.forms[0]!.video_url], ["REELS", "https://site.test/-1"]);
  const photo = ig();
  await photo.sender.send("u", make("image"));
  assert.deepEqual([photo.forms[0]!.image_url, photo.forms[0]!.caption, photo.forms.length], ["https://site.test/0", "About", 2]);
  const many = ig();
  const pages = [1, 2, 3, 4].map((n) => ({ title: `P${n}`, body: "b" }));
  await many.sender.send("u", { ...make("carousel"), pages });
  assert.deepEqual([many.forms[5]!.media_type, many.forms[5]!.children, many.forms.length], ["CAROUSEL", "c1,c2,c3,c4,c5", 7]);
});

test("not ready in time, and the daily limit", async () => {
  await assert.rejects(ig({ status: "IN_PROGRESS" }).sender.send("u", make("image")), /still processing/);
  const full = ig({ left: 0 });
  await assert.rejects(full.sender.send("u", make("image")), /daily limit/);
  assert.equal(full.forms.length, 0);
});

test("a media link works, then stops; a changed one never works", () => {
  const t = new URL(mediaLink("https://site.test/", "u", "p", 0, 1000)).searchParams.get("t")!;
  assert.equal(readMedia(t, 2000)?.id, "p");
  assert.equal(readMedia(t, 1000 + 31 * 60_000), null);
  assert.equal(readMedia(`x${t}`, 2000), null);
});
