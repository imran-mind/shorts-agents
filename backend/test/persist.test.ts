// Opening the store: file mode (no MONGODB_URI) changes nothing; with MongoDB (MONGODB_TEST_URI) the profile is
// seeded from config.json once, saves go to the database, and a fresh open reads them back.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { connectDb } from "../src/lib/db.ts";
import { exportConfig, openStore, syncVideos } from "../src/lib/persist.ts";
import { videoDocOf } from "../src/lib/videos.ts";
import { createStore, ROOT } from "../src/lib/store.ts";

const TEST_URI = process.env.MONGODB_TEST_URI;
function tempRoot(t: { after(f: () => void): void }): string {
  const root = mkdtempSync(join(tmpdir(), "shorts-persist-"));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test("file mode: no MONGODB_URI → config.json, saved by updateConfig as before", async (t) => {
  const root = tempRoot(t);
  const store = createStore(root);
  const opened = await openStore(store, { SHORTS_USER_ID: "imran" });
  assert.deepEqual(opened.info, { kind: "file", db: null, host: null, user: "imran" });
  await store.updateConfig((raw) => void (raw.language = "hinglish"));
  assert.equal(JSON.parse(readFileSync(join(root, "config.json"), "utf8")).language, "hinglish");
  await store.close();
});

test("MongoDB mode: seeds once from config.json, saves to the database (not the file), reopens with them", { skip: !TEST_URI && "MONGODB_TEST_URI not set" }, async (t) => {
  const root = tempRoot(t);
  const env = { MONGODB_URI: TEST_URI, MONGODB_DB: `shorts_test_${process.pid}_${Date.now()}`, SHORTS_USER_ID: "owner" };
  t.after(async () => {
    const db = await connectDb(env);
    await db?.dropDatabase();
    await db?.close();
  });
  const fileBefore = readFileSync(join(root, "config.json"), "utf8");
  const a = createStore(root);
  t.after(() => a.close()); // also when an assertion fails, so the client never keeps the run alive
  const first = await openStore(a, env);
  assert.equal(first.seeded, true);
  assert.equal(a.storage().kind, "mongodb");
  await a.updateConfig((raw) => void (raw.niche = "Backend and system design"));
  assert.equal(a.cfg().niche, "Backend and system design");
  assert.equal(readFileSync(join(root, "config.json"), "utf8"), fileBefore); // the file is untouched
  await a.close();

  const b = createStore(root);
  t.after(() => b.close()); // also when an assertion fails, so the client never keeps the run alive
  const again = await openStore(b, env);
  assert.equal(again.seeded, false);
  assert.equal(b.cfg().niche, "Backend and system design");
  await b.close();

  // Another user starts from config.json and doesn't see the owner's change.
  const c = createStore(root);
  t.after(() => c.close()); // also when an assertion fails, so the client never keeps the run alive
  await openStore(c, { ...env, SHORTS_USER_ID: "guest" });
  assert.notEqual(c.cfg().niche, "Backend and system design");
  await c.close();

  // db export writes the owner's profile back to config.json.
  const db = (await connectDb(env))!;
  await exportConfig(db, root);
  await db.close();
  assert.equal(JSON.parse(readFileSync(join(root, "config.json"), "utf8")).niche, "Backend and system design");
});

test("videoDocOf: nothing before the MP4; then title, status, cost, time and every path", () => {
  const run = { date: "2026-12-04-2", done: ["cover"], current: null, failed: null, log: [], costUsd: 1.064, costs: [] } as unknown as import("../src/lib/schemas.ts").RunData;
  assert.equal(videoDocOf("owner", run), null);
  Object.assign(run, {
    episode: "e04",
    render: { mp4: "C:/v/out/e04.mp4" },
    video: { duration: 49.2, sheet: "C:/v/out/review/e04.jpg" },
    meta: { title: "How Gen AI Writes Code", cover: "C:/v/out/e04-cover.jpg" },
    timing: { video: { started: "x", ms: 600_000 }, cover: { started: "x", ms: 60_000 } },
    approval: { episode: "e04", version: 1, status: "asked", channel: "local", history: [] },
    publish: { mode: "pack", postAt: "2026-12-07T13:30:00Z", archive: "C:/archive/2026/e04-gen-ai", pack: "C:/archive/2026/e04-gen-ai/upload-pack.txt" },
  });
  const d = videoDocOf("owner", run)!;
  assert.deepEqual(
    [d.episode, d.runId, d.date, d.title, d.status, d.costUsd, d.makeMs, d.seconds],
    ["e04", "2026-12-04-2", "2026-12-04", "How Gen AI Writes Code", "waiting", 1.06, 660_000, 49.2],
  );
  assert.deepEqual(d.paths, { mp4: "C:/v/out/e04.mp4", cover: "C:/v/out/e04-cover.jpg", sheet: "C:/v/out/review/e04.jpg", archive: "C:/archive/2026/e04-gen-ai", uploadPack: "C:/archive/2026/e04-gen-ai/upload-pack.txt" });
});

test("MongoDB mode: saving a run with a video upserts its document; db sync backfills every run", { skip: !TEST_URI && "MONGODB_TEST_URI not set" }, async (t) => {
  const root = tempRoot(t);
  const env = { MONGODB_URI: TEST_URI, MONGODB_DB: `shorts_test_v_${process.pid}_${Date.now()}` };
  t.after(async () => {
    const db = await connectDb(env);
    await db?.dropDatabase();
    await db?.close();
  });
  const store = createStore(root, () => new Date("2026-12-04T10:00:00"));
  t.after(() => store.close()); // also when an assertion fails, so the client never keeps the run alive
  const { db } = await openStore(store, env);
  const run = store.runState("2026-12-04");
  run.episode = "e09";
  run.note("video: planned"); // no MP4 yet: no document
  await store.flush();
  assert.equal(await db!.countVideos("owner"), 0);
  run.render = { mp4: join(root, "e09.mp4") };
  run.meta = { title: "First title" };
  run.save();
  run.meta = { title: "Better title" };
  run.save();
  await store.flush();
  const [v] = await db!.videos("owner");
  assert.equal(v?.title, "Better title");
  assert.equal(await db!.countVideos("owner"), 1);
  // A second run, saved before MongoDB was attached, comes in with db sync.
  const other = createStore(root);
  const r2 = other.runState("2026-12-03");
  Object.assign(r2, { episode: "e08", render: { mp4: join(root, "e08.mp4") } });
  r2.save();
  assert.equal(await syncVideos(store, db!), 2);
  assert.deepEqual((await db!.videos("owner")).map((x) => x.episode), ["e08", "e09"]);
  await store.close();
});
