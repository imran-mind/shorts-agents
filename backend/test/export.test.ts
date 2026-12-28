import assert from "node:assert/strict";
import type { IncomingMessage, ServerResponse } from "node:http";
import { test } from "node:test";
import { postsRoutes, type PostsCtx } from "../src/api/posts.ts";
import { memoryPosts, newPost, postCreateSchema } from "../src/lib/posts.ts";

test("E58 S58.9: the export holds only your own posts", async () => {
  const store = memoryPosts();
  for (const [user, title] of [["me", "Mine"], ["them", "Theirs"]]) await store.put(user!, "posts", newPost(postCreateSchema.parse({ kind: "text", title }), new Date()), 0);
  let body = "";
  const res = { writeHead: () => undefined, end: (b: string) => void (body = b) } as unknown as ServerResponse;
  await postsRoutes({ store, userId: "me", now: () => new Date() } as unknown as PostsCtx, { method: "GET" } as IncomingMessage, res, new URL("http://x/api/app/export"));
  assert.match(body, /Mine/);
  assert.doesNotMatch(body, /Theirs/);
});
