import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "../src/api/types.ts";
import { appMails, failedMail, readyMail, weeklyMail } from "../src/lib/appmail.ts";
import { memoryPosts, newPost, postCreateSchema } from "../src/lib/posts.ts";

test("E58 S58.8: every email but Failed links to the choices; an email that is off is not sent", async () => {
  const now = new Date("2030-01-09T10:00:00Z");
  const post: AppPost = { ...newPost(postCreateSchema.parse({ kind: "text", title: "T" }), now), status: "draft", setId: "s" };
  assert.match(readyMail("a@b.c", post, "https://x").text, /settings\?tab=notifications/);
  assert.match(weeklyMail("a@b.c", [], "2030-01-09", "https://x").text, /settings\?tab=notifications/);
  assert.doesNotMatch(failedMail("a@b.c", post, "x", "no", "https://x").text, /tab=notifications/);
  const store = memoryPosts();
  await store.put("u", "posts", post, 0);
  const sent: unknown[] = [];
  await appMails(store, [{ id: "u", email: "a@b.c", zone: "UTC", alerts: { ready: false, posted: false, weekly: false, reminders: false } }], async (m) => void sent.push(m), "https://x", now);
  assert.equal(sent.length, 0);
});
