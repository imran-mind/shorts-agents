// S61.5 (#264): user A tries the new app's routes with user B's ids; 50 users' weeks and 200 posts due at once
// (fake AI, fake platforms); the daily limits and the stop switch.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { DASHBOARD_HEADER, type AppPost, type IdeaSet, type PostPlatform } from "../src/api/types.ts";
import { createDashboard } from "../src/api/server.ts";
import { createAuth, memoryAuthStore } from "../src/lib/auth.ts";
import { draftsWork } from "../src/lib/draftsjob.ts";
import { features, openFeatures, setFeatures } from "../src/lib/features.ts";
import { fakeSender, postDue, type Sender } from "../src/lib/poster.ts";
import { memoryPosts, newPost, postCreateSchema, setCreateSchema, newSet } from "../src/lib/posts.ts";
import { createStore, ROOT } from "../src/lib/store.ts";
import { limitsFrom } from "../src/lib/usage.ts";
import { createUsers, memoryDirectory } from "../src/lib/users.ts";

async function twoUsers(t: TestContext) {
  const r = mkdtempSync(join(tmpdir(), "shorts-s615-"));
  cpSync(join(ROOT, "config.json"), join(r, "config.json"));
  const was = features();
  const on = openFeatures();
  on.sections.unifiedApp = { visible: true };
  setFeatures(on);
  const env = { SECRETS_KEY: "k".repeat(40) };
  const ownerStore = createStore(r);
  const users = createUsers({ root: r, dir: memoryDirectory("owner", "boss@example.com"), ownerId: "owner", ownerStore, env });
  let n = 0;
  const auth = createAuth({ store: memoryAuthStore(), send: async () => {}, newCode: () => ["111111", "222222"][n++ % 2]! });
  const posts = memoryPosts();
  const server = createDashboard({ store: ownerStore, root: r, env, auth, users, posts });
  await new Promise<void>((d) => server.listen(0, "127.0.0.1", d));
  t.after(() => {
    server.close();
    setFeatures(was);
    rmSync(r, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = (path: string, cookie: string, body?: unknown) =>
    fetch(base + path, body === undefined ? { headers: { cookie } } : { method: "POST", headers: { [DASHBOARD_HEADER]: "1", "content-type": "application/json", cookie }, body: JSON.stringify(body) });
  const signIn = async (email: string, code: string) => {
    await send("/api/auth/request", "", { email });
    return ((await send("/api/auth/verify", "", { email, code })).headers.get("set-cookie") ?? "").split(";")[0]!;
  };
  return { send, posts, a: await signIn("amy@example.com", "111111"), b: await signIn("bob@example.com", "222222") };
}

test("S61.5: user A gets nothing of user B's, on every route that takes an id", async (t) => {
  const s = await twoUsers(t);
  const made = async <T>(path: string, body: unknown) => (await (await s.send(path, s.b, body)).json()) as T;
  const set = await made<IdeaSet>("/api/app/sets", { idea: "Bob's secret idea", mode: "one" });
  const post = await made<AppPost>("/api/app/posts", { setId: set.id, kind: "text", platforms: ["linkedin"], title: "Bob's secret title", text: { linkedin: "Bob's secret text" }, day: "2030-01-07", times: { linkedin: "09:00" } });
  assert.ok(set.id && post.id);
  const ids = { id: post.id, version: 1 };
  const times = { id: post.id, version: 1, day: "2030-01-07", times: { linkedin: "09:00" } };
  const tries: [string, unknown?][] = [
    [`/api/app/sets/one?id=${set.id}`],
    [`/api/app/posts/one?id=${post.id}`],
    [`/api/app/card?post=${post.id}`],
    [`/api/app/card/pdf?post=${post.id}`],
    [`/api/app/video?set=${set.id}`],
    ["/api/app/sets/job", { id: set.id }],
    ["/api/app/sets/update", { id: set.id, version: 1, idea: "mine now" }],
    ["/api/app/sets/delete", { id: set.id }],
    ["/api/app/sets/restore", { id: set.id }],
    ["/api/app/sets/video", { id: set.id }],
    ["/api/app/sets/video/again", { id: set.id }],
    ["/api/app/sets/video/change", { id: set.id }],
    ["/api/app/posts", { setId: set.id, kind: "text", platforms: ["x"] }],
    ["/api/app/posts/update", { ...ids, title: "mine now" }],
    ["/api/app/posts/delete", { id: post.id }],
    ["/api/app/posts/restore", { id: post.id }],
    ["/api/app/posts/again", ids],
    ["/api/app/posts/chat", { ...ids, message: "shorter" }],
    ["/api/app/posts/posted", ids],
    ["/api/app/posts/retry", ids],
    ["/api/app/plan", { way: "now", ids: [post.id] }],
    ["/api/app/schedule", { items: [times] }],
    [`/api/app/card/photo?post=${post.id}&version=1&saved=x`, {}],
    ["/api/owner/ai"],
    ["/api/owner/ai", { stop: "all", on: true }],
  ];
  for (const [path, body] of tries) {
    const res = await s.send(path, s.a, body);
    const text = await res.text();
    assert.equal(res.status, 404, `${path}: ${res.status} ${text}`);
    assert.ok(!text.includes("secret"), path);
  }
  for (const path of ["/api/app/sets", "/api/app/posts", "/api/app/posts/list", "/api/app/posts/range?from=2000-01-01&to=2100-01-01", "/api/app/export", "/api/app/brand"]) {
    const res = await s.send(path, s.a);
    assert.equal(res.status, 200, path);
    assert.ok(!(await res.text()).includes("secret"), path);
  }
  const near = await s.send("/api/app/close", s.a, { items: [{ id: post.id, day: times.day, times: times.times }] });
  assert.deepEqual([near.status, await near.json()], [200, { items: [] }]);
  const still = (await (await s.send(`/api/app/posts/one?id=${post.id}`, s.b)).json()) as AppPost;
  assert.deepEqual([still.title, still.version], ["Bob's secret title", 1]);
  for (const path of [`/api/app/posts/one?id=${post.id}`, "/api/app/posts"]) assert.equal((await s.send(path, "")).status, 401);
});

const NOON = new Date("2030-01-07T12:00:00Z");
const due = (platform: PostPlatform, i: number): AppPost => ({ ...newPost(postCreateSchema.parse({ kind: "text", platforms: [platform], title: `t${i}` }), NOON), status: "scheduled", day: "2030-01-07", times: { [platform]: "12:00" }, zone: "UTC", deliveries: [{ platform, state: "waiting" }], version: 1 });

test("S61.5 load: 50 users make a week at once; 200 posts due in one minute all go out once", async () => {
  const store = memoryPosts();
  const users = Array.from({ length: 50 }, (_, i) => `u${i}`);
  let n = 0;
  const ai = (async () => {
    const i = ++n;
    await new Promise((d) => setTimeout(d, 5));
    return { data: { titles: [`A${i}`, `B${i}`, `C${i}`], text: { youtube: "y", linkedin: `Practice ${i}.`, instagram: `Slow ${i}.`, x: `Go ${i}.` } }, usage: { usd: 0.01, ms: 5 } };
  }) as never;
  await Promise.all(
    users.map((userId) => {
      const set = { ...newSet(setCreateSchema.parse({ idea: "scales", mode: "week", kinds: ["text"] }), NOON) };
      return draftsWork({ ai, store, userId, limits: limitsFrom({}), month: "2030-01", now: () => NOON, language: { code: "en", name: "English" }, tone: [] })(set, async () => {});
    }),
  );
  for (const u of users) assert.equal((await store.list<AppPost>(u, "posts")).length, 1);

  for (const u of users) for (let i = 0; i < 4; i++) await store.put(u, "posts", due("x", i), 0);
  const sent: { userId: string; post: string }[] = [];
  const fake = fakeSender(sent);
  let open = 0;
  let most = 0;
  const slow: Sender = {
    ...fake,
    send: async (u, p) => {
      most = Math.max(most, ++open);
      await new Promise((d) => setTimeout(d, 20));
      open--;
      return fake.send(u, p);
    },
  };
  const from = Date.now();
  await postDue(store, users, { x: slow }, () => NOON);
  assert.equal(sent.length, 200);
  assert.equal(new Set(sent.map((x) => x.post)).size, 200);
  assert.ok(most > 1 && most <= 10, `${most} at once`);
  assert.ok(Date.now() - from < 60_000);
  await postDue(store, users, { x: slow }, () => NOON);
  assert.equal(sent.length, 200);
});

test("S61.5: a user over the daily sending limit gets a clear failure; others still send", async () => {
  const store = memoryPosts();
  for (let i = 0; i < 4; i++) await store.put("busy", "posts", due("x", i), 0);
  await store.put("calm", "posts", due("x", 9), 0);
  const sent: { userId: string; post: string }[] = [];
  await postDue(store, ["busy", "calm"], { x: fakeSender(sent) }, () => NOON, undefined, 3);
  assert.deepEqual([sent.filter((s) => s.userId === "busy").length, sent.filter((s) => s.userId === "calm").length], [3, 1]);
  const failed = (await store.list<AppPost>("busy", "posts")).filter((p) => p.status === "failed");
  assert.equal(failed.length, 1);
  assert.match(failed[0]!.deliveries[0]!.reason!, /limit of 3/);
});
