// S47.5 (#171): the monthly limits.
import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryPosts } from "../src/lib/posts.ts";
import { claim, limitsFrom, monthOf, release, usage } from "../src/lib/usage.ts";

const now = new Date("2026-12-31T20:00:00Z");

test("usage: the month is the user's own", () => {
  assert.equal(monthOf(now, "Asia/Kolkata"), "2027-01");
  assert.equal(monthOf(now, "America/New_York"), "2026-12");
});

test("usage: two claims at once can't pass the limit; a key counts once; a failed try gives it back", async () => {
  const store = memoryPosts();
  const limits = limitsFrom({ APP_VIDEOS_PER_MONTH: "1" });
  const take = (k: string) => claim(store, "u", limits, "2026-12", now, { videos: [k] });
  const both = await Promise.allSettled([take("a"), take("b")]);
  assert.deepEqual(both.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  const won = both[0]!.status === "fulfilled" ? "a" : "b";
  await take(won);
  for (let i = 0; i < 2; i++) {
    await release(store, "u", "2026-12", now, { videos: [won] });
    await take(won);
  }
  const u = await usage(store, "u", limits, "2026-12");
  assert.deepEqual([u.videos.used, u.renews], [1, "2027-01-01"]);
});
