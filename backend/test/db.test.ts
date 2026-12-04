// MongoDB layer. The pure parts always run; the database parts run when MONGODB_TEST_URI is set
// (e.g. mongodb://127.0.0.1:27017), each in its own throwaway database.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { connectDb, dbSettings, fromProfileDoc, safeHost, toProfileDoc, userIdOf, type Database, type VideoDoc } from "../src/lib/db.ts";
import { configSchema } from "../src/lib/schemas.ts";
import { ROOT } from "../src/lib/store.ts";

const realConfig = () => configSchema.parse(JSON.parse(readFileSync(join(ROOT, "config.json"), "utf8")));
const TEST_URI = process.env.MONGODB_TEST_URI;

test("db settings: off without a URI; defaults; bad values refused; host never shows credentials", () => {
  assert.equal(dbSettings({}), null);
  assert.deepEqual(dbSettings({ MONGODB_URI: "mongodb://127.0.0.1:27017" }), { uri: "mongodb://127.0.0.1:27017", name: "shorts_agent", user: "owner" });
  assert.equal(dbSettings({ MONGODB_URI: "mongodb+srv://a:b@x.net", MONGODB_DB: "prod", SHORTS_USER_ID: "imran" })?.name, "prod");
  assert.throws(() => dbSettings({ MONGODB_URI: "http://x" }), /mongodb:\/\//);
  assert.throws(() => dbSettings({ MONGODB_URI: "mongodb://x", MONGODB_DB: "a.b" }), /MONGODB_DB/);
  assert.throws(() => userIdOf({ SHORTS_USER_ID: "Bad User" }), /SHORTS_USER_ID/);
  assert.equal(safeHost("mongodb+srv://me:s3cret@cluster0.ab.mongodb.net/?retryWrites=true"), "cluster0.ab.mongodb.net");
  assert.equal(safeHost("mongodb://127.0.0.1:27017/shorts"), "127.0.0.1:27017");
});

test("profile document: the real config.json splits into profile + settings and comes back the same", () => {
  const cfg = realConfig();
  const doc = toProfileDoc("owner", cfg, new Date("2026-12-05T00:00:00Z"));
  assert.deepEqual(Object.keys(doc.profile).sort(), ["audience", "channel", "description", "handle", "niche"]);
  assert.equal("channel" in doc.settings, false);
  assert.equal(doc.settings.language, cfg.language);
  assert.deepEqual(fromProfileDoc(doc), cfg);
  assert.throws(() => fromProfileDoc({ ...doc, settings: { ...doc.settings, language: "klingon" } as never }), /isn't a valid config/);
});

test("connect: a database that isn't there fails fast and says what to do", async () => {
  await assert.rejects(connectDb({ MONGODB_URI: "mongodb://127.0.0.1:1" }, { timeoutMs: 300 }), /Can't reach MongoDB at 127\.0\.0\.1:1.*remove MONGODB_URI/s);
});

test("database: profiles per user, user records, video upserts are idempotent", { skip: !TEST_URI && "MONGODB_TEST_URI not set" }, async (t) => {
  const db = (await connectDb({ MONGODB_URI: TEST_URI, MONGODB_DB: `shorts_test_${process.pid}_${Date.now()}` })) as Database;
  t.after(async () => {
    await db.dropDatabase();
    await db.close();
  });
  assert.equal(db.info.kind, "mongodb");
  const cfg = realConfig();
  assert.equal(await db.loadConfig("owner"), null);
  await db.saveConfig("owner", cfg);
  await db.saveConfig("guest", { ...cfg, channel: "Guest channel", language: "hinglish" });
  assert.deepEqual(await db.loadConfig("owner"), cfg);
  assert.equal((await db.loadConfig("guest"))?.language, "hinglish");
  assert.deepEqual((await db.users()).map((u) => [u._id, u.name]), [["guest", "Guest channel"], ["owner", cfg.channel]]);

  const video: VideoDoc = {
    userId: "owner", episode: "e01", runId: "2026-12-04", date: "2026-12-04", title: "T", version: 1, status: "waiting",
    seconds: 58, costUsd: 1, makeMs: 60_000, youtubeId: null, postAt: null,
    paths: { mp4: "C:/v/e01.mp4", cover: null, sheet: null, archive: null, uploadPack: null },
  };
  await db.upsertVideo(video);
  await db.upsertVideo({ ...video, status: "approved" });
  await db.upsertVideo({ ...video, userId: "guest" });
  assert.equal(await db.countVideos("owner"), 1);
  const [v] = await db.videos("owner");
  assert.equal(v?.status, "approved");
  assert.equal(v?.paths.mp4, "C:/v/e01.mp4");
  assert.ok(v?.createdAt instanceof Date);
  assert.equal(await db.countVideos("guest"), 1);
});
