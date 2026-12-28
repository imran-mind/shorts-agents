import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "../src/api/types.ts";
import { fakeSender, postDue } from "../src/lib/poster.ts";
import { changePost, memoryPosts, newPost, postCreateSchema } from "../src/lib/posts.ts";

const NOW = new Date("2026-12-28T13:31:00Z"); // 19:01 in Kolkata
const now = () => NOW;
async function setup(more: Partial<AppPost> = {}, n = 1) {
  const store = memoryPosts();
  for (let i = 0; i < n; i++) {
    const base = newPost(postCreateSchema.parse({ kind: "text", platforms: ["x"], text: { x: "Hi" } }), NOW);
    await store.put<AppPost>("u", "posts", { ...base, status: "scheduled", detail: null, day: "2026-12-28", times: { x: "19:00" }, zone: "Asia/Kolkata", deliveries: [{ platform: "x", state: "waiting" }], ...more }, 0);
  }
  const first = async () => (await store.list<AppPost>("u", "posts"))[0]!;
  return { store, first };
}

test("due goes out once; not due, deleted and by hand don't", async () => {
  const sent: { userId: string; post: string }[] = [];
  const due = await setup();
  await postDue(due.store, ["u"], { x: fakeSender(sent) }, now);
  await postDue(due.store, ["u"], { x: fakeSender(sent) }, now);
  assert.equal(sent.length, 1);
  assert.equal((await due.first()).status, "posted");
  for (const more of [{ times: { x: "19:30" } }, { deletedAt: NOW.toISOString() }, { byHand: ["x"] }, { status: "draft" }] as Partial<AppPost>[]) {
    const s = await setup(more);
    await postDue(s.store, ["u"], { x: fakeSender(sent) }, now);
    assert.equal(sent.length, 1, JSON.stringify(more));
  }
});

test("two workers and 100 posts: exactly 100 sends", async () => {
  const sent: { userId: string; post: string }[] = [];
  const s = await setup({}, 100);
  await Promise.all([postDue(s.store, ["u"], { x: fakeSender(sent) }, now, undefined, 100), postDue(s.store, ["u"], { x: fakeSender(sent) }, now, undefined, 100)]);
  assert.equal(sent.length, 100);
  assert.equal(new Set(sent.map((x) => x.post)).size, 100);
});

test("stopped in the middle: asked first, never sent blindly", async () => {
  const sending = { deliveries: [{ platform: "x" as const, state: "sending" as const, at: "2026-12-28T13:00:00Z" }] };
  const sent: { userId: string; post: string }[] = [];
  const there = await setup(sending);
  sent.push({ userId: "u", post: (await there.first()).id });
  await postDue(there.store, ["u"], { x: fakeSender(sent) }, now);
  assert.equal((await there.first()).status, "posted");
  assert.equal(sent.length, 1);
  const unsure = await setup(sending);
  await postDue(unsure.store, ["u"], { x: { ...fakeSender(sent), find: async () => "unknown" } }, now);
  assert.equal((await unsure.first()).status, "failed");
  assert.equal(sent.length, 1);
});

test("too late is not sent; not connected waits; a post being sent can't be changed", async () => {
  const sent: { userId: string; post: string }[] = [];
  const late = await setup({ times: { x: "12:00" } });
  await postDue(late.store, ["u"], { x: fakeSender(sent) }, now);
  assert.match((await late.first()).deliveries[0]!.reason!, /missed/);
  const off = await setup();
  await postDue(off.store, ["u"], { x: { ...fakeSender(sent), ready: async () => false } }, now);
  assert.equal((await off.first()).status, "failed");
  assert.equal(sent.length, 0);
  const busy = await setup({ deliveries: [{ platform: "x", state: "sending", at: NOW.toISOString() }] });
  const post = await busy.first();
  assert.throws(() => changePost(post, { day: "2026-12-30" }, NOW), /being posted/);
});
