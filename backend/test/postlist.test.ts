import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost, IdeaSet } from "../src/api/types.ts";
import { postList } from "../src/lib/postlist.ts";
import { newPost, postCreateSchema } from "../src/lib/posts.ts";

const make = (title: string, status: AppPost["status"], more: Partial<AppPost> & { deletedAt?: string } = {}): AppPost => ({ ...newPost(postCreateSchema.parse({ kind: "text", platforms: ["x"], title }), new Date("2030-01-01T00:00:00Z")), status, ...more });
const set = { id: "s1", idea: "Teach loops", sources: [], deletedAt: null } as unknown as IdeaSet;
const titles = (posts: AppPost[], o: Partial<Parameters<typeof postList>[2]> = {}) => postList(posts, [set], { tab: "all", q: "", page: 1, ...o }).items.map((p) => p.title);

test("order: failed, drafts, soonest scheduled, newest posted", () => {
  const all = [
    make("old", "posted", { day: "2030-01-01" }),
    make("new", "posted", { day: "2030-01-05" }),
    make("later", "scheduled", { day: "2030-02-02" }),
    make("soon", "scheduled", { day: "2030-02-01" }),
    make("draft", "draft"),
    make("bad", "failed"),
    make("gone", "draft", { deletedAt: "x" }),
  ];
  assert.deepEqual(titles(all), ["bad", "draft", "soon", "later", "new", "old"]);
  assert.deepEqual(titles(all, { tab: "posted" }), ["new", "old"]);
});

test("one idea stays together; search looks in the idea and the text", () => {
  const all = [make("a", "posted", { setId: "s1" }), make("b", "failed", { setId: "s1" }), make("c", "draft"), make("d", "draft", { text: { x: "about cats" } })];
  const list = postList(all, [set], { tab: "all", q: "", page: 1 });
  assert.deepEqual(list.items.map((p) => p.title).slice(0, 2), ["b", "a"]);
  assert.deepEqual(list.ideas.s1, { title: "Teach loops", count: 2, drafts: false });
  assert.deepEqual(titles(all, { q: "LOOPS" }), ["b", "a"]);
  assert.deepEqual(titles(all, { q: "cats" }), ["d"]);
});

test("8 on a page; a page past the end shows the last one", () => {
  const all = Array.from({ length: 17 }, (_, i) => make(`p${i}`, "draft"));
  const last = postList(all, [], { tab: "all", q: "", page: 9 });
  assert.deepEqual([last.page, last.pages, last.total, last.items.length], [3, 3, 17, 1]);
});
