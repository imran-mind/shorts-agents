import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "../src/api/types.ts";
import { newPost, postCreateSchema } from "../src/lib/posts.ts";
import { youtubeSender } from "../src/lib/postyoutube.ts";
import { createUploader } from "../src/lib/youtube.ts";

const post: AppPost = newPost(postCreateSchema.parse({ kind: "video", platforms: ["youtube"], title: "A <b> title", text: { youtube: "About it #x" }, media: ["a.mp4"], aiLabel: true }), new Date());

function sender(answer: (url: string) => Response, sent: string[] = []) {
  const uploader = createUploader({
    accessToken: async () => "t",
    readFile: async () => new Uint8Array([1]),
    fetch: (async (url: string | URL, init?: RequestInit) => (sent.push(typeof init?.body === "string" ? init.body : String(url)), answer(String(url)))) as typeof fetch,
  });
  return youtubeSender(async () => ({ uploader, video: async () => ({ file: "a.mp4", cover: "c.jpg", tags: ["x"] }) }));
}
const good = (url: string) =>
  url.includes("uploadType") ? new Response("{}", { headers: { location: "https://up.test/s" } }) : url.startsWith("https://up.test") ? Response.json({ id: "abc" }) : new Response("{}", { status: 403 });
const refused = (status: number, reason: string) => () => Response.json({ error: { message: "no", errors: [{ reason }] } }, { status });

test("public, AI label, link; a refused cover still counts as posted", async () => {
  const sent: string[] = [];
  assert.deepEqual(await sender(good, sent).send("u", post), { url: "https://youtu.be/abc" });
  const body = JSON.parse(sent[0]!) as { snippet: { title: string }; status: Record<string, unknown> };
  assert.equal(body.snippet.title, "A b title");
  assert.deepEqual([body.status.privacyStatus, body.status.containsSyntheticMedia, body.status.publishAt], ["public", true, undefined]);
});

test("quota full and sign-in ended say why", async () => {
  await assert.rejects(sender(refused(403, "quotaExceeded")).send("u", post), /quota is used up/);
  await assert.rejects(sender(refused(401, "authError")).send("u", post), /Connect YouTube again/);
});
