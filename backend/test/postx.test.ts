import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "../src/api/types.ts";
import { xCost, xLength, xSender } from "../src/lib/postx.ts";
import { newPost, postCreateSchema } from "../src/lib/posts.ts";

const make = (kind: AppPost["kind"], extra: object = {}): AppPost => newPost(postCreateSchema.parse({ kind, platforms: ["x"], title: "T", text: { x: "Hi" }, ...extra }), new Date());

function x(o: { pictures?: number; spent?: number; fail?: string; video?: string } = {}) {
  const calls: { url: string; body: any }[] = [];
  const fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    if (o.fail) return Response.json({ detail: o.fail }, { status: 403 });
    if (u.endsWith("finalize")) return Response.json({ data: { processing_info: { state: "pending" } } });
    if (u.includes("STATUS")) return Response.json({ data: { processing_info: { state: o.video ?? "succeeded" } } });
    return Response.json({ data: { id: "m1" } });
  }) as typeof globalThis.fetch;
  const sender = xSender(async () => ({ token: "t", pictures: () => o.pictures ?? 1, picture: async () => Buffer.from([1]), video: async () => Buffer.from([1]) }), { cap: 1, spent: async () => o.spent ?? 0.015 }, { fetch, sleep: async () => {} });
  return { sender, calls };
}

test("length and cost", () => {
  assert.equal(xLength("ab 🎉 https://example.com/a/very/long/path"), 29);
  assert.deepEqual([xCost("hello"), xCost("see site.com")], [0.015, 0.2]);
});

test("each kind", async () => {
  const text = x();
  assert.deepEqual(await text.sender.send("u", make("text")), { url: "https://x.com/i/status/m1" });
  assert.deepEqual([text.calls.length, text.calls[0]!.body], [1, { text: "Hi" }]);
  const many = x({ pictures: 4 });
  await many.sender.send("u", make("carousel"));
  assert.equal(many.calls.at(-1)!.body.media.media_ids.length, 4);
  const video = x();
  await video.sender.send("u", make("video", { media: ["a.mp4"] }));
  assert.deepEqual(video.calls.at(-1)!.body.media, { media_ids: ["m1"] });
});

test("video not ready, cap reached, same text twice, too much", async () => {
  await assert.rejects(x({ video: "failed" }).sender.send("u", make("video", { media: ["a.mp4"] })), /video ready/);
  const capped = x({ spent: 1.01 });
  await assert.rejects(capped.sender.send("u", make("text")), /limit for X/);
  assert.equal(capped.calls.length, 0);
  await assert.rejects(x({ fail: "duplicate content" }).sender.send("u", make("text")), /already posted/);
  await assert.rejects(x({ pictures: 5 }).sender.send("u", make("carousel")), /Nothing was cut/);
  await assert.rejects(x().sender.send("u", { ...make("text"), text: { x: "a".repeat(281) } }), /280/);
});
