import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost, IdeaSet } from "@contract";
import { stopped, waiting, week } from "./home.ts";

const set = (id: string, more: Partial<IdeaSet> = {}) => ({ id, mode: "week", kinds: [], createdAt: id, ...more }) as unknown as IdeaSet;
const post = (id: string, more: Partial<AppPost>) => ({ id, setId: null, status: "draft", detail: "check", deliveries: [], day: null, ...more }) as unknown as AppPost;

test("create home: the newest unfinished idea, not repeated below", () => {
  const posts = [post("1", { setId: "b", detail: "approved" }), post("2", { setId: "b" }), post("3", { status: "failed", detail: null, deliveries: [{ platform: "linkedin", state: "failed" }] }), post("4", {})];
  const s = stopped([set("a"), set("b")], posts)!;
  assert.deepEqual([s.set.id, s.note, s.step], ["b", "1 of 2 approved", "check"]);
  assert.deepEqual(waiting(posts, s.set.id).map((w) => [w.post.id, w.note, w.action]), [["3", "Failed on LinkedIn", "Fix"], ["4", "Needs your check", "Check"]]);
  assert.equal(stopped([set("a", { job: { status: "done", step: 3, of: "", server: "" } })], [])!.note, "The plan is ready");
});

test("create home: the week starts on Monday and marks today", () => {
  const w = week("2026-12-27", [post("1", { day: "2026-12-21", status: "failed" })]); // a Sunday
  assert.deepEqual([w[0]!.day, w[6]!.today, w[0]!.failed, w[1]!.posts.length], ["2026-12-21", true, true, 0]);
});
