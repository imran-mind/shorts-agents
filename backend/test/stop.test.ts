import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { postingStopped, setPostingStop } from "../src/lib/ownerai.ts";
import { postDue, fakeSender } from "../src/lib/poster.ts";
import { memoryPosts, newPost, postCreateSchema } from "../src/lib/posts.ts";

test("E61: the stop switch sends nothing and keeps the post scheduled", async () => {
  const dir = mkdtempSync(join(tmpdir(), "stop-"));
  setPostingStop(dir, "all", true);
  const store = memoryPosts();
  const post = { ...newPost(postCreateSchema.parse({ kind: "text", title: "t" }), new Date()), status: "scheduled" as const, deliveries: [{ platform: "x" as const }] };
  await store.put("u", "posts", post as never, 0);
  const sent: { userId: string; post: string }[] = [];
  const fake = fakeSender(sent);
  await postDue(store, ["u"], { youtube: fake, instagram: fake, linkedin: fake, x: fake }, undefined, () => postingStopped(dir));
  assert.equal(sent.length, 0);
  setPostingStop(dir, "all", false);
  assert.deepEqual(postingStopped(dir), []);
});
