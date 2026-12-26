// S49.1/S49.2 (#181, #182): the checks on a draft, and only missing drafts are written.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost, IdeaSet } from "../src/api/types.ts";
import { draftProblem, draftsWork, fitX, type Draft } from "../src/lib/draftsjob.ts";
import { xLength } from "../src/lib/platformrules.ts";
import { memoryPosts } from "../src/lib/posts.ts";
import { limitsFrom, usage } from "../src/lib/usage.ts";

const good: Draft = { titles: ["Start slow", "Count aloud first", "Why speed waits"], text: { youtube: "y", linkedin: "Slow practice works. #x", instagram: "Slow. #a", x: "Slow." } };

test("drafts: empty, same titles, wrong script, copies and a long X text are caught", () => {
  const all = ["linkedin", "x"] as const;
  assert.equal(draftProblem(good, [...all], "en", []), null);
  assert.match(draftProblem({ ...good, titles: ["a", "A!", "b"] }, [...all], "en", [])!, /different/);
  assert.match(draftProblem({ ...good, text: { ...good.text, linkedin: " " } }, [...all], "en", [])!, /empty/);
  assert.match(draftProblem({ ...good, text: { ...good.text, linkedin: "धीरे" } }, [...all], "hinglish", [])!, /English letters/);
  assert.match(draftProblem(good, [...all], "ar", [])!, /language/);
  assert.match(draftProblem(good, [...all], "en", ["slow practice works x"])!, /copies/);
  const long = { ...good, text: { ...good.text, x: "practise ".repeat(60) } };
  assert.match(draftProblem(long, [...all], "en", [])!, /280/);
  assert.ok(xLength(`Count aloud first\n${fitX(long).text.x}`) <= 280);
});

test("drafts: one per ticked kind, counted once; adding a kind writes only that one", async () => {
  const store = memoryPosts();
  let calls = 0;
  const work = draftsWork({
    ai: (async () => ({ data: { ...good, text: { ...good.text, linkedin: `Post ${++calls}` } }, usage: { usd: 0.01, ms: 1 } })) as never,
    store, userId: "u", limits: limitsFrom({}), month: "2026-12", now: () => new Date("2026-12-10T00:00:00Z"), language: { code: "en", name: "English" }, tone: [],
  });
  const set = { id: "s", mode: "week", idea: "scales", kinds: ["video", "text"], points: [], sources: [], platforms: [], day: null } as unknown as IdeaSet;
  await work(set, async () => {});
  await work({ ...set, kinds: ["video", "text", "pdf"] }, async () => {});
  const posts = await store.list<AppPost>("u", "posts");
  assert.deepEqual(posts.map((p) => p.kind).sort(), ["pdf", "text"]);
  assert.deepEqual([calls, (await usage(store, "u", limitsFrom({}), "2026-12")).posts.used, posts[0]!.titleOptions.length], [2, 2, 3]);
});
