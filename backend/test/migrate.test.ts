import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "../src/api/types.ts";
import { memoryLinkedIn, newIdea } from "../src/lib/linkedin.ts";
import { migrate } from "../src/lib/migrate.ts";
import { memoryPosts } from "../src/lib/posts.ts";

test("E61: old LinkedIn posts are copied once; nothing gets scheduled", async () => {
  const from = memoryLinkedIn();
  const idea = newIdea({ day: "2026-01-05", type: "auto", about: "Old idea", thoughts: "words" }, new Date("2026-01-01T00:00:00Z"));
  await from.savePost("u", idea);
  await from.savePost("u", { ...idea, id: "done1", status: "posted", link: "https://www.linkedin.com/x", postedAt: "2026-01-05T09:00:00.000Z" });
  const to = memoryPosts();
  assert.deepEqual(await migrate(from, to, ["u"], false), [{ user: "u", old: 2, copied: 2, already: 0 }]);
  assert.equal((await to.list("u", "posts")).length, 0);
  await migrate(from, to, ["u"], true);
  assert.deepEqual(await migrate(from, to, ["u"], true), [{ user: "u", old: 2, copied: 0, already: 2 }]);
  const posts = await to.list<AppPost>("u", "posts");
  assert.deepEqual(posts.map((p) => p.status).sort(), ["draft", "posted"]);
});
