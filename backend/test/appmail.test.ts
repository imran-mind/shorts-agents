import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "../src/api/types.ts";
import { appMails, failedMail, type MailUser } from "../src/lib/appmail.ts";
import type { Mail } from "../src/lib/mail.ts";
import { memoryPosts, newPost, postCreateSchema } from "../src/lib/posts.ts";

// A Tuesday, so no weekly summary.
const now = new Date("2030-01-01T10:00:00Z");
const user = (alerts: Partial<MailUser["alerts"]> = {}): MailUser => ({ id: "u", email: "a@b.test", zone: "UTC", alerts: { ready: true, posted: false, weekly: true, reminders: true, ...alerts } });
const make = (more: Partial<AppPost>): AppPost => ({ ...newPost(postCreateSchema.parse({ kind: "video", platforms: ["linkedin", "instagram"], title: "Big\r\nBcc: x@y.z <b>", media: ["a.mp4"] }), now), ...more });

async function run(post: AppPost, u = user(), times = 2) {
  const store = memoryPosts();
  await store.put("u", "posts", post, 0);
  const sent: Mail[] = [];
  for (let i = 0; i < times; i++) await appMails(store, [u], async (m) => void sent.push(m), "https://site.test", now);
  return sent;
}
const failed: Partial<AppPost> = { status: "failed", deliveries: [{ platform: "linkedin", state: "failed", reason: "No" }, { platform: "instagram", state: "posted", url: "https://i.test/1" }] };

test("failed: one email, always, with a clean title", async () => {
  const sent = await run(make(failed), user({ ready: false, posted: false, weekly: false }));
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.subject, "Failed on LinkedIn: Big Bcc: x@y.z <b>");
  assert.match(sent[0]!.text, /Your post did not go out on LinkedIn\n\nNo\nInstagram already has it\.\n\nFix it now:\nhttps:\/\/site\.test\/dashboard\/create\?set=&step=done/);
});

test("ready and posted follow the choices", async () => {
  const ready = make({ status: "draft", detail: "check" });
  assert.match((await run(ready))[0]!.subject, /^Draft ready/);
  assert.equal((await run(ready, user({ ready: false }))).length, 0);
  const posted = make({ status: "posted", deliveries: [{ platform: "instagram", state: "posted", url: "https://i.test/1" }] });
  assert.equal((await run(posted)).length, 0);
  assert.equal((await run(posted, user({ posted: true }))).length, 1);
});

test("a failed send is tried again", async () => {
  const store = memoryPosts();
  await store.put("u", "posts", make(failed), 0);
  await appMails(store, [user()], async () => Promise.reject(new Error("down")), "https://site.test", now);
  const sent: Mail[] = [];
  await appMails(store, [user()], async (m) => void sent.push(m), "https://site.test", now);
  assert.equal(sent.length, 1);
});

test("weekly summary: Monday morning, once", async () => {
  const store = memoryPosts();
  await store.put("u", "posts", make({ status: "posted", day: "2030-01-03", deliveries: [{ platform: "instagram", state: "posted" }] }), 0);
  const sent: Mail[] = [];
  const monday = new Date("2030-01-07T09:30:00Z");
  for (let i = 0; i < 2; i++) await appMails(store, [user()], async (m) => void sent.push(m), "https://site.test", monday);
  assert.equal(sent.length, 1);
  assert.match(sent[0]!.text, /1 post went out last week[\s\S]*Empty days this week: Mon 7 Jan/);
  assert.ok(failedMail("a@b.test", make(failed), "x", "r", "b"));
});
