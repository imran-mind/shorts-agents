// S47.6 (#172): the job behind "Working on it".
import assert from "node:assert/strict";
import { test } from "node:test";
import { createJobs, STOPPED, type JobWork } from "../src/lib/appjobs.ts";
import { memoryPosts, newSet, setCreateSchema } from "../src/lib/posts.ts";
import type { IdeaSet } from "../src/api/types.ts";

const settle = () => new Promise((r) => setTimeout(r, 20));
const make = async () => {
  const store = memoryPosts();
  const set = { ...newSet(setCreateSchema.parse({ idea: "scales", mode: "week" }), new Date()), version: 1 };
  await store.put<IdeaSet>("u", "sets", set, 0);
  return { store, get: async () => (await store.get<IdeaSet>("u", "sets", set.id))!, set };
};

test("jobs: runs once; done stays done for the same idea; a failure keeps the idea and needs a retry", async () => {
  const jobs = createJobs();
  const { store, get } = await make();
  let runs = 0;
  let fail = true;
  const work: JobWork = async () => {
    runs++;
    if (fail) throw new Error("boom");
    return { points: [{ text: "a", links: [], own: true }] };
  };
  await Promise.all([jobs.start(store, "u", await get(), work, false), jobs.start(store, "u", await get(), work, false)]);
  await settle();
  assert.deepEqual([runs, (await get()).job?.status, (await get()).idea], [1, "failed", "scales"]);
  await jobs.start(store, "u", await get(), work, false);
  assert.equal(runs, 1);
  fail = false;
  await jobs.start(store, "u", await get(), work, true);
  await settle();
  await jobs.start(store, "u", await get(), work, false);
  assert.deepEqual([runs, (await get()).job?.status, (await get()).points.length], [2, "done", 1]);
});

test("jobs: after a restart a job left working reads as failed", async () => {
  const { store, get } = await make();
  await createJobs().start(store, "u", await get(), () => new Promise(() => {}), false);
  assert.deepEqual([createJobs().seen("u", await get()).job?.error], [STOPPED]);
});
