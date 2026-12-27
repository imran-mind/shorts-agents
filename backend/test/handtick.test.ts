import assert from "node:assert/strict";
import { test } from "node:test";
import { handReminders } from "../src/lib/handtick.ts";
import { memoryPosts, newPost, postCreateSchema } from "../src/lib/posts.ts";
import type { AppPost } from "../src/api/types.ts";
import type { Mail } from "../src/lib/mail.ts";

test("one reminder, when the post's time has come", async () => {
  const store = memoryPosts();
  const base = newPost(postCreateSchema.parse({ kind: "text", platforms: ["x"], text: { x: "Hi" } }), new Date("2026-12-28T00:00:00Z"));
  await store.put<AppPost>("u", "posts", { ...base, status: "scheduled", detail: null, byHand: ["x"], day: "2026-12-28", times: { x: "19:00" }, zone: "Asia/Kolkata" }, 0);
  const sent: Mail[] = [];
  const run = (at: string) => handReminders(store, [{ id: "u", email: "a@example.com" }], async (m) => void sent.push(m), "https://site.test", new Date(at));
  await run("2026-12-28T13:00:00Z");
  assert.equal(sent.length, 0);
  await run("2026-12-28T13:31:00Z");
  await run("2026-12-28T14:00:00Z");
  assert.equal(sent.length, 1);
  assert.match(sent[0]!.text, /https:\/\/site\.test\/dashboard\/create\?set=&step=done&ids=/);
});
