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

test("database: a user's keys are one document; saves at once keep each other's key; old per-key rows move in (E16)", { skip: !TEST_URI && "MONGODB_TEST_URI not set" }, async (t) => {
  const { MongoClient } = await import("mongodb");
  const name = `shorts_test_${process.pid}_${Date.now()}_k`;
  // The old shape (one document per key, unique on userId + name), as an earlier version left it.
  const raw = await MongoClient.connect(TEST_URI!);
  const old = raw.db(name).collection("user_secrets");
  await old.createIndex({ userId: 1, name: 1 }, { unique: true });
  const at = new Date("2026-12-06T01:10:57Z");
  await old.insertMany([
    { userId: "owner", name: "YT_API_KEY", sealed: "v1.a", updatedAt: at },
    { userId: "owner", name: "TELEGRAM_CHAT_ID", sealed: "v1.b", updatedAt: at },
    { userId: "owner", name: "_ENV_IMPORTED", sealed: "v1.c", updatedAt: at },
    { userId: "u-amy00001", name: "OPENAI_API_KEY", sealed: "v1.d", updatedAt: at },
  ]);
  const db = (await connectDb({ MONGODB_URI: TEST_URI, MONGODB_DB: name })) as Database;
  t.after(async () => {
    await db.dropDatabase();
    await db.close();
    await raw.close();
  });
  const docs = await old.find({}, { projection: { _id: 0 } }).sort({ userId: 1 }).toArray();
  assert.deepEqual(docs, [
    { userId: "owner", keys: { YT_API_KEY: "v1.a", TELEGRAM_CHAT_ID: "v1.b" }, importedFromEnv: at, updatedAt: at },
    { userId: "u-amy00001", keys: { OPENAI_API_KEY: "v1.d" }, updatedAt: at },
  ]);
  assert.ok(!(await old.indexes()).some((i) => i.name === "userId_1_name_1"));
  assert.ok((await old.indexes()).some((i) => i.name === "userId_1" && i.unique));

  const dir = db.directory("owner", "boss@example.com");
  assert.deepEqual(await dir.secrets("owner"), { YT_API_KEY: "v1.a", TELEGRAM_CHAT_ID: "v1.b" });
  assert.deepEqual(await dir.envImported("owner"), ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "YT_CLIENT_ID", "YT_CLIENT_SECRET", "YT_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]); // an older record: every name but the Google voice
  assert.equal(await dir.envImported("u-amy00001"), null);
  await dir.setEnvImported("owner", new Date(), ["YT_API_KEY", "GOOGLE_TTS_API_KEY"]);
  assert.deepEqual(await dir.envImported("owner"), ["YT_API_KEY", "GOOGLE_TTS_API_KEY"]);

  // Two forms saved at the same moment: both keys stay. A removal takes only its own key.
  await Promise.all([dir.setSecret("u-bob00001", "TELEGRAM_BOT_TOKEN", "v1.t"), dir.setSecret("u-bob00001", "ANTHROPIC_API_KEY", "v1.k"), dir.setSecret("u-bob00001", "YT_API_KEY", "v1.y")]);
  assert.deepEqual(await dir.secrets("u-bob00001"), { TELEGRAM_BOT_TOKEN: "v1.t", ANTHROPIC_API_KEY: "v1.k", YT_API_KEY: "v1.y" });
  await dir.setSecret("u-bob00001", "YT_API_KEY", null);
  assert.deepEqual(await dir.secrets("u-bob00001"), { TELEGRAM_BOT_TOKEN: "v1.t", ANTHROPIC_API_KEY: "v1.k" });
  assert.equal(await old.countDocuments({ userId: "u-bob00001" }), 1); // one document per user
  await assert.rejects(dir.setSecret("u-bob00001", "keys.$evil", "x"), /isn't a key name/);

  // A second start finds nothing old to move.
  const again = (await connectDb({ MONGODB_URI: TEST_URI, MONGODB_DB: name })) as Database;
  await again.close();
  assert.equal(await old.countDocuments(), 3);
});

test("database: the new app's posts are per user and a stale save is refused (#157)", { skip: !TEST_URI && "MONGODB_TEST_URI not set" }, async (t) => {
  const { newPost, postCreateSchema } = await import("../src/lib/posts.ts");
  const db = (await connectDb({ MONGODB_URI: TEST_URI, MONGODB_DB: `shorts_test_p_${process.pid}_${Date.now()}` })) as Database;
  t.after(async () => {
    await db.dropDatabase();
    await db.close();
  });
  const post = newPost(postCreateSchema.parse({ kind: "text", platforms: ["x"] }), new Date());
  assert.equal(await db.posts.put("amy", "posts", post, 0), true);
  assert.equal(await db.posts.get("bob", "posts", post.id), null);
  assert.equal(await db.posts.put("amy", "posts", { ...post, version: 2 }, 1), true);
  assert.equal(await db.posts.put("amy", "posts", { ...post, version: 2 }, 1), false);
  assert.deepEqual((await db.posts.list("amy", "posts")).map((p) => p.version), [2]);
});
