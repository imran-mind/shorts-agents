// S45.3 (#157): status rules, the file store and /api/app/*.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { DASHBOARD_HEADER, type AppPost, type DraftDetail, type PostStatus } from "../src/api/types.ts";
import { createDashboard } from "../src/api/server.ts";
import { features, openFeatures, setFeatures } from "../src/lib/features.ts";
import { canDetail, canMove, changePost, filePosts, memoryPosts, newPost, postCreateSchema } from "../src/lib/posts.ts";
import { createStore, ROOT } from "../src/lib/store.ts";

test("status changes: every allowed and refused one", () => {
  const statuses: PostStatus[] = ["draft", "scheduled", "posted", "failed"];
  const ok = new Set(["draft>scheduled", "scheduled>draft", "scheduled>posted", "scheduled>failed", "failed>scheduled", "failed>draft"]);
  for (const a of statuses) for (const b of statuses) assert.equal(canMove(a, b), a === b || ok.has(`${a}>${b}`), `${a}>${b}`);
  const details: DraftDetail[] = ["check", "approved", "story", "making", "stopped"];
  const fine = new Set(["story>making", "making>check", "making>stopped", "stopped>making", "stopped>story", "check>approved", "check>making", "check>story", "approved>check", "approved>making"]);
  for (const a of details) for (const b of details) assert.equal(canDetail(a, b), a === b || fine.has(`${a}>${b}`), `${a}>${b}`);
});

async function app(t: TestContext) {
  const r = mkdtempSync(join(tmpdir(), "shorts-posts-"));
  cpSync(join(ROOT, "config.json"), join(r, "config.json"));
  const was = features();
  const on = openFeatures();
  on.sections.unifiedApp = { visible: true };
  setFeatures(on);
  const server = createDashboard({ store: createStore(r), root: r, env: {} });
  await new Promise<void>((d) => server.listen(0, "127.0.0.1", d));
  t.after(() => {
    server.close();
    setFeatures(was);
    rmSync(r, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/app`;
  return {
    get: async (path: string) => (await fetch(base + path)).json(),
    status: async (path: string) => (await fetch(base + path)).status,
    post: async (path: string, body: unknown) => {
      const res = await fetch(base + path, { method: "POST", headers: { [DASHBOARD_HEADER]: "1", "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: res.status, body: (await res.json()) as AppPost & { error?: string } };
    },
  };
}

test("API: create, approve, schedule, change, delete and undo; wrong jumps and stale saves refused", async (t) => {
  const a = await app(t);
  const set = (await a.post("/sets", { idea: "Teach loops", mode: "one" })).body;
  assert.equal((await a.post("/sets", { idea: "x", mode: "one", sources: Array(4).fill({ kind: "file", name: "n", text: "t" }) })).status, 400);
  const made = (await a.post("/posts", { setId: set.id, kind: "text", platforms: ["linkedin"], text: { linkedin: "Hello" } })).body;
  assert.deepEqual([made.status, made.detail, made.version], ["draft", "check", 1]);
  assert.equal((await a.post("/posts/update", { id: made.id, version: 1, status: "posted" })).status, 400);
  assert.equal((await a.post("/posts/update", { id: made.id, version: 1, status: "scheduled" })).status, 409);
  const approved = (await a.post("/posts/update", { id: made.id, version: 1, approved: true })).body;
  const reworded = (await a.post("/posts/update", { id: made.id, version: approved.version, title: "New" })).body;
  assert.deepEqual([reworded.detail, reworded.history.length], ["check", 1]);
  assert.equal((await a.post("/posts/update", { id: made.id, version: approved.version, title: "Other tab" })).status, 409);
  const again = (await a.post("/posts/update", { id: made.id, version: reworded.version, approved: true })).body;
  const set2 = (await a.post("/posts/update", { id: made.id, version: again.version, status: "scheduled", day: "2026-12-31", times: { linkedin: "09:00" } })).body;
  assert.deepEqual([set2.status, set2.detail, set2.deliveries], ["scheduled", null, [{ platform: "linkedin", state: "waiting" }]]);
  const edited = (await a.post("/posts/update", { id: made.id, version: set2.version, title: "Edited" })).body;
  assert.equal(edited.status, "scheduled");
  await a.post("/posts/delete", { id: made.id });
  assert.equal((await a.get("/posts")).items.length, 0);
  assert.equal(await a.status(`/posts/one?id=${made.id}`), 404);
  await a.post("/posts/restore", { id: made.id });
  assert.equal((await a.get("/posts")).items.length, 1);
});

test("stores: another user reads and changes nothing; the file store keeps posts", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "shorts-posts-file-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const store of [memoryPosts(), filePosts(dir)]) {
    const post = newPost(postCreateSchema.parse({ kind: "text", platforms: ["x"] }), new Date());
    assert.equal(await store.put("amy", "posts", post, 0), true);
    assert.equal(await store.get("bob", "posts", post.id), null);
    assert.equal(await store.get("amy", "posts", "__proto__"), null);
    assert.equal(await store.put("amy", "posts", post, 0), false);
    assert.equal((await store.list("amy", "posts")).length, 1);
  }
  assert.equal((await filePosts(dir).list("amy", "posts")).length, 1);
});

test("a video that kept a time is scheduled when approved, unless the time passed", () => {
  const now = new Date("2026-12-28T08:00:00Z");
  const post = { ...newPost(postCreateSchema.parse({ kind: "video", platforms: ["youtube"], media: ["a.mp4"] }), now), held: true, day: "2026-12-29", times: { youtube: "19:00" }, zone: "Asia/Kolkata" };
  assert.equal(changePost(post, { approved: true }, now).status, "scheduled");
  const late = changePost(post, { approved: true }, new Date("2026-12-30T00:00:00Z"));
  assert.deepEqual([late.status, late.detail, late.held], ["draft", "approved", false]);
});
