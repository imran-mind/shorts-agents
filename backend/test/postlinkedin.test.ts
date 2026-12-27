import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "../src/api/types.ts";
import { linkedinSender, littleText } from "../src/lib/postlinkedin.ts";
import { newPost, postCreateSchema } from "../src/lib/posts.ts";

const make = (kind: AppPost["kind"], extra: object = {}): AppPost => newPost(postCreateSchema.parse({ kind, platforms: ["linkedin"], title: "T", text: { linkedin: "Hi (all) #tips 🎉\nBye" }, ...extra }), new Date());

function li(o: { pictures?: number; status?: number } = {}) {
  const calls: { url: string; body: any }[] = [];
  const fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    if (o.status) return Response.json({ message: "no" }, { status: o.status });
    if (u.includes("initializeUpload")) return Response.json({ value: { uploadUrl: "https://up.test/1", image: "urn:li:image:1", document: "urn:li:document:1", video: "urn:li:video:1", uploadToken: "", uploadInstructions: [{ uploadUrl: "https://up.test/v", firstByte: 0, lastByte: 1 }] } });
    if (u.includes("/videos/")) return Response.json({ status: "AVAILABLE" });
    return new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:7", etag: "e1" } });
  }) as typeof globalThis.fetch;
  const sender = linkedinSender(async () => ({ accountId: "me", token: "t", pictures: () => o.pictures ?? 1, picture: async () => Buffer.from([1]), video: async () => Buffer.from([1, 2]) }), { fetch, sleep: async () => {} });
  return { sender, calls, post: () => calls.at(-1)!.body };
}

test("special characters, line breaks, emoji and hashtags", () => {
  assert.equal(littleText("Hi (all) #tips_1 🎉\na_b @x"), "Hi \\(all\\) {hashtag|\\#|tips\\_1} 🎉\na\\_b \\@x");
});

test("each kind", async () => {
  const text = li();
  assert.deepEqual(await text.sender.send("u", make("text")), { url: "https://www.linkedin.com/feed/update/urn:li:share:7/" });
  assert.deepEqual([text.calls.length, text.post().content, text.post().author], [1, undefined, "urn:li:person:me"]);
  const one = li();
  await one.sender.send("u", make("image"));
  assert.equal(one.post().content.media.id, "urn:li:image:1");
  const many = li({ pictures: 3 });
  await many.sender.send("u", make("carousel"));
  assert.equal(many.post().content.multiImage.images.length, 3);
  const pdf = li({ pictures: 2 });
  await pdf.sender.send("u", make("pdf"));
  assert.equal(pdf.post().content.media.id, "urn:li:document:1");
  const video = li();
  await video.sender.send("u", make("video", { media: ["a.mp4"] }));
  assert.equal(video.post().content.media.id, "urn:li:video:1");
  assert.deepEqual(video.calls.find((c) => c.url.includes("finalize"))!.body.finalizeUploadRequest.uploadedPartIds, ["e1"]);
});

test("ended access and too many requests", async () => {
  await assert.rejects(li({ status: 401 }).sender.send("u", make("text")), /signed you out/);
  await assert.rejects(li({ status: 429 }).sender.send("u", make("text")), /too many requests/);
});
