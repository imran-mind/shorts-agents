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
  // E15: one day after a video is done its entry goes; another user's same episode stays.
  await db.deleteVideo("owner", video.episode);
  await db.deleteVideo("owner", video.episode); // twice: fine
  assert.equal(await db.countVideos("owner"), 0);
  assert.equal(await db.countVideos("guest"), 1);
  await db.upsertVideo(video);
});

test("database, several users (E14): logins map to users, each profile and secret is kept per user", { skip: !TEST_URI && "MONGODB_TEST_URI not set" }, async (t) => {
  const { cpSync, mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { createStore } = await import("../src/lib/store.ts");
  const { createUsers } = await import("../src/lib/users.ts");
  const db = (await connectDb({ MONGODB_URI: TEST_URI, MONGODB_DB: `shorts_test_${process.pid}_${Date.now()}_u` })) as Database;
  const root = mkdtempSync(join(tmpdir(), "shorts-dbusers-"));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  t.after(async () => {
    await db.dropDatabase();
    await db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const dir = db.directory("owner", "boss@example.com");
  assert.equal(await dir.userIdFor("boss@example.com"), "owner");
  const [a1, a2] = await Promise.all([dir.userIdFor("amy@example.com"), dir.userIdFor("amy@example.com")]); // two first logins at once
  assert.equal(a1, a2);
  assert.match(a1, /^u-[a-z0-9]{8}$/);
  assert.equal(await dir.userIdFor("amy@example.com"), a1);
  assert.notEqual(await dir.userIdFor("bob@example.com"), a1);
  assert.deepEqual((await dir.userIds())[0], "owner");
  assert.equal((await dir.userIds()).length, 3);
  assert.equal((await db.users()).find((u) => u._id === "owner")?.email, "boss@example.com");

  const env = { SECRETS_KEY: "k".repeat(40) };
  const users = createUsers({ root, dir, ownerId: "owner", ownerStore: createStore(root), env });
  const amy = await users.forEmail("amy@example.com");
  assert.equal(amy.store.cfg().channel, "");
  await amy.store.updateConfig((raw) => void (raw.channel = "Amy's channel"));
  await users.saveSecret(amy.userId, "TELEGRAM_CHAT_ID", "555");
  await users.saveSecret(amy.userId, "YT_CLIENT_ID", "987654321-own.apps.googleusercontent.com");
  assert.ok(!JSON.stringify(await dir.secrets(amy.userId)).includes("555")); // sealed in MongoDB

  // A restart: everything comes back from MongoDB.
  const again = createUsers({ root, dir: db.directory("owner", "boss@example.com"), ownerId: "owner", ownerStore: createStore(root), env });
  const amy2 = await again.forEmail("amy@example.com");
  assert.equal(amy2.store.cfg().channel, "Amy's channel");
  assert.equal((await again.envFor(amy2)).TELEGRAM_CHAT_ID, "555");
  assert.equal((await again.envFor(amy2)).YT_CLIENT_ID, "987654321-own.apps.googleusercontent.com"); // their own Google app (S14.9)
  assert.deepEqual((await again.ownKeys(amy2.userId)).sort(), ["TELEGRAM_CHAT_ID", "YT_CLIENT_ID"]);
  assert.equal((await again.forEmail("bob@example.com")).store.cfg().channel, "");
  assert.equal((await db.loadConfig("owner")), null); // the owner's profile untouched by other users
});
