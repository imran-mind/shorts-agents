import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "../src/api/types.ts";
import { fakeSender, postDue, type Sender } from "../src/lib/poster.ts";
import { ShortProblem } from "../src/lib/postfail.ts";
import { changePost, memoryPosts, newPost, postCreateSchema } from "../src/lib/posts.ts";

const due = new Date("2030-01-01T10:00:00Z");
async function setup() {
  const store = memoryPosts();
  const post: AppPost = { ...newPost(postCreateSchema.parse({ kind: "text", platforms: ["linkedin", "instagram"], title: "T" }), due), status: "scheduled", day: "2030-01-01", times: { linkedin: "10:00", instagram: "10:00" } };
  post.deliveries = post.platforms.map((platform) => ({ platform, state: "waiting" }));
  await store.put("u", "posts", post, 0);
  return { store, get: async () => (await store.get<AppPost>("u", "posts", post.id))! };
}
const at = (min: number) => () => new Date(due.getTime() + min * 60_000);
const of = (p: AppPost, platform: string) => p.deliveries.find((d) => d.platform === platform)!;

test("a short problem is tried again with longer waits, then fails on that platform only", async () => {
  const { store, get } = await setup();
  let tries = 0;
  const linkedin: Sender = { ready: async () => true, send: async () => { tries++; throw new ShortProblem("LinkedIn has had too many requests. Try again later."); }, find: async () => "unknown" };
  const instagram = fakeSender();
  const pass = (min: number) => postDue(store, ["u"], { linkedin, instagram }, at(min));
  await pass(0);
  assert.deepEqual([of(await get(), "linkedin").state, of(await get(), "instagram").state, (await get()).status], ["waiting", "posted", "scheduled"]);
  await pass(1);
  assert.equal(tries, 1);
  for (const min of [2, 12, 42]) await pass(min);
  const post = await get();
  assert.equal(tries, 4);
  assert.deepEqual([of(post, "linkedin").state, of(post, "linkedin").action, of(post, "instagram").state, post.status], ["failed", "retry", "posted", "failed"]);
});

test("a post being sent cannot be changed", async () => {
  const { get } = await setup();
  const post = await get();
  post.deliveries[0]!.state = "sending";
  assert.throws(() => changePost(post, { title: "New" }, due), /being posted now/);
});
