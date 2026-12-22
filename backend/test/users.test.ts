import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { applyChannel, createDashboard, episodeOfFile } from "../src/api/server.ts";
import { createAuth, memoryAuthStore } from "../src/lib/auth.ts";
import { createAuth as createYtAuth, loadToken, SCOPES, TOKEN_ENV, TOKEN_SECRET, tokenFits, tokenPath, writeToken } from "../src/lib/oauth.ts";
import { checkSecret, secretBox } from "../src/lib/secrets.ts";
import { createStore, dataDirFromEnv, ROOT } from "../src/lib/store.ts";
import { claudeEnv, claudeLoginHere, needKey } from "../src/lib/llm.ts";
import { allDataDirs, busyJobs, createUsers, hasBorrowedChannel, memoryDirectory, newUserConfig, userDataDir } from "../src/lib/users.ts";
import { connectionRemoved, createConnect, myChannel } from "../src/lib/ytconnect.ts";

const KEY = "k".repeat(40);

function root(t: TestContext) {
  const r = mkdtempSync(join(tmpdir(), "shorts-users-"));
  t.after(() => rmSync(r, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(r, "config.json"));
  return r;
}

test("data folders: the owner keeps data/, others get data/users/<id>/; SHORTS_DATA_DIR can't escape", () => {
  assert.equal(userDataDir("/app", "owner", "owner"), join("/app", "data"));
  assert.equal(userDataDir("/app", "u-abc", "owner"), join("/app", "data", "users", "u-abc"));
  assert.throws(() => userDataDir("/app", "../x", "owner"), /valid user id/);
  const r = join(tmpdir(), "app");
  assert.equal(dataDirFromEnv(r, {}), join(r, "data"));
  assert.equal(dataDirFromEnv(r, { SHORTS_DATA_DIR: join(r, "data", "users", "u-1") }), join(r, "data", "users", "u-1"));
  for (const bad of [join(r, "data", "users"), join(r, "elsewhere"), join(r, "data", "users", "a", "b")]) assert.throws(() => dataDirFromEnv(r, { SHORTS_DATA_DIR: bad }), /SHORTS_DATA_DIR/, bad);
});

test("a new user's config: empty profile, none of the owner's lists, their own archive folder", () => {
  const base = createStore(ROOT).cfg();
  const c = newUserConfig({ ...base, reply: { guideLink: "https://x.y" } }, "u-abc");
  assert.deepEqual([c.channel, c.handle, c.niche, c.description, c.audience], ["", "", "", "", ""]);
  assert.deepEqual([c.research.searches, c.research.channels, c.reply], [[], [], undefined]);
  assert.equal(c.archive.root, "../archive/users/u-abc");
  assert.equal(c.language, base.language); // app settings kept
  assert.equal(base.channel.length > 0, true); // the owner's config is untouched
  // E18: the owner's cloned voice is never copied; a new user starts on Kokoro instead of the owner's clone.
  const cloned = { ...base, video: { ...base.video, engine: "fish" as const, clones: { fish: { "en-IN": { id: "owner-voice", at: "a", consentAt: "c" } } } } };
  const n = newUserConfig(cloned, "u-new");
  // E21: the feature config's default voice (Fish), never the owner's clone: Kokoro speaks until they record their own.
  assert.deepEqual([n.video.engine, n.video.clones], ["fish", {}]);
  assert.equal(cloned.video.clones.fish?.["en-IN"]?.id, "owner-voice");
  assert.equal(newUserConfig({ ...base, video: { ...base.video, engine: "google" } }, "u-g").video.engine, "fish"); // E21: never the owner's engine, the config's default
});

test("secrets: sealed values open again; another key can't; bad values are refused", () => {
  const box = secretBox({ SECRETS_KEY: KEY })!;
  const sealed = box.seal("123:secret");
  assert.ok(!sealed.includes("secret"));
  assert.equal(box.open(sealed), "123:secret");
  assert.throws(() => secretBox({ SECRETS_KEY: "x".repeat(40) })!.open(sealed), /SECRETS_KEY/);
  assert.equal(secretBox({}), null);
  assert.throws(() => secretBox({ SECRETS_KEY: "short" }), /32 characters/);
  assert.equal(checkSecret("TELEGRAM_BOT_TOKEN", "123456789:AAH-abcdefghijklmnopqrstuvwxyz012345"), null);
  assert.match(checkSecret("TELEGRAM_BOT_TOKEN", "nope") ?? "", /BotFather/);
  assert.equal(checkSecret("TELEGRAM_CHAT_ID", "-100123456"), null);
  assert.match(checkSecret("TELEGRAM_CHAT_ID", "abc") ?? "", /number/);
});

test("users: the owner email is the owner; others get their own store; jobs never get the owner's keys (E16)", async (t) => {
  const r = root(t);
  const ownerStore = createStore(r);
  const dir = memoryDirectory("owner", "boss@example.com");
  const users = createUsers({ root: r, dir, ownerId: "owner", ownerStore, env: { TELEGRAM_BOT_TOKEN: "owner-bot", TELEGRAM_CHAT_ID: "1", YT_API_KEY: "app", ANTHROPIC_API_KEY: "sk-ant-owner", OPENAI_API_KEY: "sk-owner", CLAUDE_CODE_OAUTH_TOKEN: "owner-login", PATH: "/bin", SECRETS_KEY: KEY } });
  const boss = await users.forEmail("boss@example.com");
  assert.deepEqual([boss.userId, boss.owner, boss.store === ownerStore], ["owner", true, true]);
  const a = await users.forEmail("a@example.com");
  assert.match(a.userId, /^u-[a-z0-9]{8}$/);
  assert.equal(a.owner, false);
  assert.equal(a.store.dataDir, join(r, "data", "users", a.userId));
  assert.equal(a.store.cfg().channel, "");
  assert.equal((await users.forEmail("a@example.com")).userId, a.userId); // the same user next time

  const envA = await users.envFor(a);
  assert.deepEqual([envA.TELEGRAM_BOT_TOKEN, envA.YT_API_KEY, envA.SHORTS_USER_ID, envA.SHORTS_DATA_DIR], [undefined, undefined, a.userId, a.store.dataDir]);
  assert.deepEqual([envA.ANTHROPIC_API_KEY, envA.OPENAI_API_KEY, envA.CLAUDE_CODE_OAUTH_TOKEN, envA.SHORTS_OWN_KEYS, envA.PATH], [undefined, undefined, undefined, "1", "/bin"]);
  await users.saveSecret(a.userId, "TELEGRAM_BOT_TOKEN", "a-bot");
  await users.saveSecret(a.userId, "OPENAI_API_KEY", "sk-amy");
  assert.equal((await users.envFor(a)).TELEGRAM_BOT_TOKEN, "a-bot");
  assert.equal((await users.envFor(a)).OPENAI_API_KEY, "sk-amy");
  const envBoss = await users.envFor(boss);
  // One rule for everyone (E16): the owner's jobs don't get .env's personal keys or this machine's Claude login either.
  assert.deepEqual([envBoss.ANTHROPIC_API_KEY, envBoss.CLAUDE_CODE_OAUTH_TOKEN, envBoss.TELEGRAM_BOT_TOKEN, envBoss.SHORTS_OWN_KEYS, envBoss.PATH], [undefined, undefined, undefined, "1", "/bin"]);
  assert.ok(!JSON.stringify(await dir.secrets(a.userId)).includes("a-bot")); // stored sealed

  const noKey = createUsers({ root: r, dir, ownerId: "owner", ownerStore, env: {} });
  await assert.rejects(noKey.saveSecret(a.userId, "TELEGRAM_CHAT_ID", "1"), /SECRETS_KEY/);
});

test("one video at a time across users: a live lock in any user's folder counts", (t) => {
  const r = root(t);
  mkdirSync(join(r, "data", "users", "u-a"), { recursive: true });
  assert.deepEqual(allDataDirs(r), [join(r, "data"), join(r, "data", "users", "u-a")]);
  assert.equal(busyJobs(r), 0);
  writeFileSync(join(r, "data", "users", "u-a", "run.lock"), String(process.pid)); // this test process is alive
  assert.equal(busyJobs(r), 1);
});

test("applyChannel fills the profile from the channel; the user's own words stay", () => {
  const raw: Record<string, unknown> = { channel: "", handle: "", description: "" };
  applyChannel(raw, { id: "UC1", title: "My Channel", handle: "@mine", description: "About me", avatar: "https://yt3.ggpht.com/a.jpg", subscribers: 10, videoCount: 3 });
  assert.deepEqual(raw, { channel: "My Channel", handle: "@mine", channelId: "UC1", avatar: "https://yt3.ggpht.com/a.jpg", description: "About me" });
  const mine: Record<string, unknown> = { channel: "x", handle: "@old", description: "Mine", avatar: "old" };
  applyChannel(mine, { id: "UC1", title: "T", handle: "", description: "theirs", avatar: null, subscribers: null, videoCount: 0 });
  assert.deepEqual([mine.handle, mine.description, mine.avatar], ["@old", "Mine", undefined]);
  assert.equal(episodeOfFile("/v/out/e09-ai-tokens.mp4"), "e09");
  assert.equal(episodeOfFile("e10.jpg"), "e10");
  assert.equal(episodeOfFile("e1x.jpg"), "e1");
  assert.equal(episodeOfFile("sheet.jpg"), null);
});

/** Google's token and YouTube endpoints, faked. */
const google = (async (url: string | URL, init?: RequestInit) => {
  const u = String(url);
  if (u.includes("oauth2.googleapis.com/token")) {
    const body = new URLSearchParams(String(init?.body));
    return Response.json(body.get("grant_type") === "authorization_code" ? { refresh_token: "r1", access_token: "a1", scope: SCOPES.join(" ") } : { access_token: "a2", expires_in: 3600 });
  }
  if (u.includes("youtube/v3/channels"))
    return Response.json({ items: [{ id: "UC9", snippet: { title: "Second Channel", customUrl: "@second", thumbnails: { high: { url: "https://yt3.ggpht.com/x.jpg" } } }, statistics: { subscriberCount: "42", videoCount: "7" } }] });
  if (u.includes("/revoke")) return new Response("");
  return new Response("{}", { status: 404 });
}) as typeof fetch;

test("Connect YouTube: start gives Google's URL; finish checks state, saves the token and reads the channel", async (t) => {
  const r = root(t);
  const dataDir = join(r, "data", "users", "u-a");
  const c = createConnect({ env: { YT_CLIENT_ID: "cid", YT_CLIENT_SECRET: "cs" }, fetch: google });
  const url = new URL(c.start("u-a", dataDir));
  assert.equal(url.searchParams.get("redirect_uri"), "http://127.0.0.1:4789/api/youtube/callback");
  const state = url.searchParams.get("state")!;
  await assert.rejects(c.finish(new URLSearchParams({ state: "forged", code: "x" })), /expired/);
  const done = await c.finish(new URLSearchParams({ state, code: "the-code" }));
  assert.equal(done.userId, "u-a");
  assert.deepEqual(done.channel, { id: "UC9", title: "Second Channel", handle: "@second", description: "", avatar: "https://yt3.ggpht.com/x.jpg", subscribers: 42, videoCount: 7 });
  assert.ok(existsSync(tokenPath(dataDir)));
  await assert.rejects(c.finish(new URLSearchParams({ state, code: "again" })), /expired/); // a state works once
  await c.disconnect({ userId: "u-a", dataDir });
  assert.ok(!existsSync(tokenPath(dataDir)));
  assert.throws(() => createConnect({ env: {} }).start("u-a", dataDir), /client ID and client secret/);
  // S19.7: where the site brings the keys, the user isn't sent to add their own.
  assert.throws(() => createConnect({ env: {} }).start("u-a", dataDir, { SHORTS_KEYS: "platform" }), /tell the site owner/);
  assert.equal(await myChannel("t", (async () => Response.json({ items: [] })) as unknown as typeof fetch), null);
});

test("S19.7: the owner's channel picture and id never reach another user; accounts that have them are cleaned once", async (t) => {
  const r = root(t);
  const ownerStore = createStore(r);
  await ownerStore.updateConfig((raw) => Object.assign(raw, { avatar: "https://yt3.ggpht.com/owner.jpg", channelId: "UCowner" }));
  const base = ownerStore.cfg();
  const fresh = newUserConfig(base, "u-new");
  assert.deepEqual([fresh.avatar, fresh.channelId], [undefined, undefined]);
  assert.equal(base.channelId, "UCowner");

  const old = { ...fresh, avatar: base.avatar, channelId: base.channelId };
  const dir = memoryDirectory("owner", "boss@example.com");
  await dir.saveConfig("u-old", old);
  await dir.saveConfig("u-mine", { ...old, channel: "Mine", handle: "@mine", avatar: "https://yt3.ggpht.com/mine.jpg", channelId: "UCmine" });
  const users = createUsers({ root: r, dir, ownerId: "owner", ownerStore, env: {} });
  const cleaned = (await users.forId("u-old")).store.cfg();
  assert.deepEqual([cleaned.avatar, cleaned.channelId], [undefined, undefined]);
  assert.equal((await dir.loadConfig("u-old"))?.avatar, undefined); // saved, not only shown
  assert.equal((await users.forId("u-mine")).store.cfg().channelId, "UCmine"); // their own channel stays
  assert.equal(hasBorrowedChannel({ ...old, channel: "Same channel" }, base, true), false); // really connected to it
});

test("S19.7: half a Google app saved (an id without its secret) falls back to the site's app", async (t) => {
  const r = root(t);
  const env = { SECRETS_KEY: KEY, SHARED_YT_CLIENT_ID: "site-id", SHARED_YT_CLIENT_SECRET: "site-secret" };
  const users = createUsers({ root: r, dir: memoryDirectory("owner", "boss@example.com"), ownerId: "owner", ownerStore: createStore(r), env });
  const amy = await users.forEmail("amy@example.com");
  await users.saveSecret(amy.userId, "YT_CLIENT_ID", "half");
  const e = await users.envFor(amy);
  assert.deepEqual([e.YT_CLIENT_ID, e.YT_CLIENT_SECRET, e.SHORTS_YT_APP], ["site-id", "site-secret", "shared"]);
});

// ---------- Two users through the API ----------

async function twoUsers(t: TestContext) {
  const r = root(t);
  mkdirSync(join(r, "video", "out"), { recursive: true });
  writeFileSync(join(r, "video", "out", "e05-owners-video.mp4"), "owner's");
  mkdirSync(join(r, "video", "public", "images"), { recursive: true });
  writeFileSync(join(r, "video", "public", "images", "e05-01.webp"), "owner's");
  const ownerStore = createStore(r);
  const run = ownerStore.runState("2026-12-04");
  run.episode = "e05";
  run.save();
  const env = { SECRETS_KEY: KEY, YT_CLIENT_ID: "cid", YT_CLIENT_SECRET: "cs", TELEGRAM_BOT_TOKEN: "owner-bot", TELEGRAM_CHAT_ID: "1" };
  const dir = memoryDirectory("owner", "boss@example.com");
  const users = createUsers({ root: r, dir, ownerId: "owner", ownerStore, env });
  let n = 0;
  const codes = ["111111", "222222"];
  const auth = createAuth({ store: memoryAuthStore(), send: async () => {}, newCode: () => codes[n++ % 2]! });
  const spawned: { args: string[]; env: NodeJS.ProcessEnv; child: import("node:events").EventEmitter }[] = [];
  const { EventEmitter } = await import("node:events");
  const spawnCli = (args: string[], _log: string, e: NodeJS.ProcessEnv) => {
    const child = Object.assign(new EventEmitter(), { pid: 1 });
    spawned.push({ args, env: e, child });
    return child as never;
  };
  const connect = createConnect({ env, fetch: google });
  const server = createDashboard({ store: ownerStore, root: r, env, auth, users, spawnCli, connect });
  await new Promise<void>((d) => server.listen(0, "127.0.0.1", d));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown, cookie = "") =>
    fetch(base + path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json", cookie }, body: JSON.stringify(body) });
  const signIn = async (email: string, code: string) => {
    await post("/api/auth/request", { email });
    const v = await post("/api/auth/verify", { email, code });
    return (v.headers.get("set-cookie") ?? "").split(";")[0]!;
  };
  const boss = await signIn("boss@example.com", "111111");
  const amy = await signIn("amy@example.com", "222222");
  const get = (path: string, cookie: string) => fetch(base + path, { headers: { cookie }, redirect: "manual" });
  return { r, base, boss, amy, get, post, spawned, users, dir };
}

test("API, two users: each sees their own profile, runs and ideas; media, keys and the CLI login are the owner's", async (t) => {
  const s = await twoUsers(t);
  const me = (await (await s.get("/api/auth/me", s.amy)).json()) as { userId: string; owner: boolean };
  assert.equal(me.owner, false);
  const bossState = await (await s.get("/api/state", s.boss)).json();
  const amyState = await (await s.get("/api/state", s.amy)).json();
  assert.equal(bossState.profile.handle, "@imranshaikh0404");
  assert.deepEqual([amyState.profile.name, amyState.profile.handle, amyState.runs], ["", "", []]);
  assert.ok(amyState.needs.some((n: string) => /Connect YouTube/.test(n)));
  assert.deepEqual(amyState.secrets.keys, []); // none of the app's keys, not even masked
  assert.deepEqual(amyState.google, { own: { oauth: false, apiKey: false }, redirectUri: "http://127.0.0.1:4789/api/youtube/callback", shared: false, using: null });
  assert.equal(amyState.connections.telegram, false); // never the owner's bot

  assert.equal((await s.post("/api/ideas", { date: amyState.today, text: "Amy's idea" }, s.amy)).status, 200);
  assert.equal((await (await s.get("/api/state", s.amy)).json()).ideas.length, 1);
  assert.ok(!(await (await s.get("/api/state", s.boss)).json()).ideas.some((i: { text: string }) => i.text === "Amy's idea"));
  assert.ok(existsSync(join(s.r, "data", "users", me.userId, "ideas.json")));

  const video = `/media?p=${encodeURIComponent(join(s.r, "video", "out", "e05-owners-video.mp4"))}`;
  assert.equal((await s.get(video, s.boss)).status, 200);
  assert.equal((await s.get(video, s.amy)).status, 404);
  const picture = `/media?p=${encodeURIComponent(join(s.r, "video", "public", "images", "e05-01.webp"))}`; // E43
  assert.deepEqual([(await s.get(picture, s.boss)).status, (await s.get(picture, s.amy)).status], [200, 404]);
  assert.equal((await s.get(`/media?p=${encodeURIComponent(join(s.r, "data", "runs", "2026-12-04.json"))}`, s.amy)).status, 404);

  assert.equal((await s.post("/api/secret?name=YT_CLIENT_ID", {}, s.amy)).status, 403);
  assert.equal((await s.post("/api/cmd?c=login", {}, s.amy)).status, 403);
  const gen = await s.post("/api/generate", { prompt: "x" }, s.amy);
  assert.equal(gen.status, 400);
  assert.match((await gen.json()).error, /Connect YouTube first/);
});

test("S19.8: approving runs the tick for that user only, with their own env", async (t) => {
  const s = await twoUsers(t);
  const run = createStore(s.r).runState("2026-12-04");
  run.approval = { episode: "e05", version: 1, status: "asked", channel: "local", history: [] };
  run.save();
  assert.equal((await s.post("/api/approve?ep=e05", {}, s.boss)).status, 200);
  const job = s.spawned.at(-1)!;
  assert.deepEqual(job.args, ["tick"]);
  assert.deepEqual([job.env.SHORTS_TICK_ONE, job.env.SHORTS_USER_ID], ["1", "owner"]); // not every user's tick
});

test("API, two users: jobs run with the user's folder and keys; one video at a time; Telegram saved per user", async (t) => {
  const s = await twoUsers(t);
  const me = (await (await s.get("/api/auth/me", s.amy)).json()) as { userId: string };
  assert.equal((await s.post("/api/connections/keys", { values: { TELEGRAM_BOT_TOKEN: "bad" } }, s.amy)).status, 400);
  const saved = await s.post("/api/connections/keys", { values: { TELEGRAM_BOT_TOKEN: "123456789:AAH-abcdefghijklmnopqrstuvwxyz012345", TELEGRAM_CHAT_ID: "555" } }, s.amy);
  assert.equal(saved.status, 200);
  assert.equal((await (await s.get("/api/state", s.amy)).json()).connections.telegram, true);

  assert.equal((await s.post("/api/cmd?c=telegram-id", {}, s.amy)).status, 202);
  const job = s.spawned.at(-1)!;
  assert.deepEqual([job.args, job.env.SHORTS_USER_ID, job.env.SHORTS_DATA_DIR, job.env.TELEGRAM_CHAT_ID], [["telegram-id"], me.userId, join(s.r, "data", "users", me.userId), "555"]);
  assert.equal((await (await s.get("/api/state", s.boss)).json()).job, null); // Amy's job isn't the owner's

  // The owner too makes videos only with a key they saved (E16), and their jobs get their saved keys, not .env's.
  assert.equal((await s.post("/api/generate", { prompt: "tokens" }, s.boss)).status, 400);
  assert.equal((await s.post("/api/connections/keys", { values: { ANTHROPIC_API_KEY: "sk-ant-api03-boss-abcdefghijklmnopqrstuv" } }, s.boss)).status, 200);
  assert.equal((await s.post("/api/generate", { prompt: "tokens" }, s.boss)).status, 202);
  const bossJob = s.spawned.at(-1)!.env;
  assert.deepEqual([bossJob.SHORTS_USER_ID, bossJob.ANTHROPIC_API_KEY, bossJob.TELEGRAM_BOT_TOKEN], ["owner", "sk-ant-api03-boss-abcdefghijklmnopqrstuv", undefined]);
});

test("API: Connect YouTube redirects to Google and back; the profile fills in from the channel", async (t) => {
  const s = await twoUsers(t);
  // E16: without their own app keys, Connect YouTube says where to add them.
  const none = await s.get("/api/youtube/connect", s.amy);
  assert.match(decodeURIComponent(none.headers.get("location") ?? ""), /YouTube app keys .* Set up/);
  assert.equal((await s.post("/api/connections/keys", { values: { YT_CLIENT_ID: OWN.clientId, YT_CLIENT_SECRET: OWN.clientSecret } }, s.amy)).status, 200);
  const start = await s.get("/api/youtube/connect", s.amy);
  assert.equal(start.status, 302);
  const google = new URL(start.headers.get("location")!);
  assert.equal(google.host, "accounts.google.com");
  const back = await fetch(`${s.base}/api/youtube/callback?state=${google.searchParams.get("state")}&code=c1`, { redirect: "manual" }); // no cookie: Google's redirect
  assert.equal(back.status, 302);
  assert.equal(back.headers.get("location"), "/dashboard/profile?youtube=connected");
  const st = await (await s.get("/api/state", s.amy)).json();
  assert.deepEqual([st.profile.name, st.profile.handle, st.profile.avatar, st.connections.youtubeLogin], ["Second Channel", "@second", "https://yt3.ggpht.com/x.jpg", true]);
  assert.equal((await (await s.get("/api/state", s.boss)).json()).profile.handle, "@imranshaikh0404");
  const bad = await fetch(`${s.base}/api/youtube/callback?state=nope&code=c1`, { redirect: "manual" });
  assert.match(decodeURIComponent(bad.headers.get("location") ?? ""), /\/dashboard\/profile\?youtube=This YouTube sign-in link has expired/);
  // S19.10: Disconnect deletes what YouTube told us about Amy at once (Google's 7-day rule); her own work stays.
  const amyStore = (await s.users.forEmail("amy@example.com")).store;
  const d = amyStore.dataDir;
  mkdirSync(join(d, "cache"), { recursive: true });
  for (const f of ["channel-stats.json", "discovered-channels.json", "genre.json", "cache/youtube-2026-12-04.json", "cache/other.json"]) writeFileSync(join(d, f), "{}");
  amyStore.posted.set([{ episode: "e01", title: "T", postAt: "2026-12-01T13:30:00.000Z", stats: [{ day: 3, at: "2026-12-04T00:00:00.000Z", views: 5, source: "analytics" }] }] as never);
  const off = await s.post("/api/youtube/disconnect", {}, s.amy);
  assert.equal(off.status, 200);
  assert.match((await off.json()).message, /deleted/);
  const after = await (await s.get("/api/state", s.amy)).json();
  assert.equal(after.connections.youtubeLogin, false);
  assert.deepEqual([after.profile.name, after.profile.handle, after.profile.avatar ?? null], ["", "", null]);
  for (const f of ["channel-stats.json", "discovered-channels.json", "genre.json", "cache/youtube-2026-12-04.json"]) assert.ok(!existsSync(join(d, f)), f);
  assert.ok(existsSync(join(d, "cache/other.json")));
  assert.deepEqual(amyStore.posted.get().map((p) => [p.episode, p.stats]), [["e01", undefined]]);
  assert.equal((await (await s.get("/api/state", s.boss)).json()).profile.handle, "@imranshaikh0404", "the owner's channel is untouched");
});

// ---------- S14.9: a user's own Google app ----------

const OWN = { clientId: "987654321-ownclient.apps.googleusercontent.com", clientSecret: "GOCSPX-own-secret-abcdefghijklmnop", apiKey: "AIzaSyOWN-key-abcdefghijklmnopqrstuvwxy" };

test("Google keys: format checks", () => {
  assert.equal(checkSecret("YT_CLIENT_ID", OWN.clientId), null);
  assert.match(checkSecret("YT_CLIENT_ID", "abc") ?? "", /googleusercontent/);
  assert.equal(checkSecret("YT_CLIENT_SECRET", OWN.clientSecret), null);
  assert.match(checkSecret("YT_CLIENT_SECRET", "short") ?? "", /GOCSPX/);
  assert.equal(OWN.apiKey.length, 39);
  assert.equal(checkSecret("YT_API_KEY", OWN.apiKey), null);
  assert.match(checkSecret("YT_API_KEY", "nope") ?? "", /AIza/);
});

test("users: a user's own Google keys are theirs only; the app's are never theirs (E16)", async (t) => {
  const r = root(t);
  const dir = memoryDirectory("owner", "boss@example.com");
  const users = createUsers({ root: r, dir, ownerId: "owner", ownerStore: createStore(r), env: { YT_API_KEY: "shared", YT_CLIENT_ID: "shared-id", YT_CLIENT_SECRET: "shared-secret", SECRETS_KEY: KEY } });
  const a = await users.forEmail("a@example.com");
  const b = await users.forEmail("b@example.com");
  await users.saveSecret(a.userId, "YT_CLIENT_ID", OWN.clientId);
  await users.saveSecret(a.userId, "YT_API_KEY", OWN.apiKey);
  const envA = await users.envFor(a);
  assert.deepEqual([envA.YT_CLIENT_ID, envA.YT_CLIENT_SECRET, envA.YT_API_KEY], [OWN.clientId, undefined, OWN.apiKey]);
  const envB = await users.envFor(b);
  assert.deepEqual([envB.YT_CLIENT_ID, envB.YT_API_KEY], [undefined, undefined]);
  assert.deepEqual((await users.ownKeys(a.userId)).sort(), ["YT_API_KEY", "YT_CLIENT_ID"]);
  assert.deepEqual(await users.ownKeys(b.userId), []);
  assert.equal((await users.envFor(await users.forEmail("boss@example.com"))).YT_CLIENT_ID, undefined); // the owner too: only saved keys
});

test("Connect YouTube with the user's own client: Google sees their client id; the code is exchanged with their secret", async (t) => {
  const r = root(t);
  const dataDir = join(r, "data", "users", "u-a");
  const bodies: string[] = [];
  const spy = (async (url: string | URL, init?: RequestInit) => {
    if (String(url).includes("oauth2.googleapis.com/token")) bodies.push(String(init?.body));
    return google(url, init);
  }) as typeof fetch;
  const c = createConnect({ env: { YT_CLIENT_ID: "shared-id", YT_CLIENT_SECRET: "shared-secret" }, fetch: spy });
  const url = new URL(c.start("u-a", dataDir, { YT_CLIENT_ID: OWN.clientId, YT_CLIENT_SECRET: OWN.clientSecret }));
  assert.equal(url.searchParams.get("client_id"), OWN.clientId);
  await c.finish(new URLSearchParams({ state: url.searchParams.get("state")!, code: "c" }));
  const exchange = new URLSearchParams(bodies[0]);
  assert.deepEqual([exchange.get("client_id"), exchange.get("client_secret")], [OWN.clientId, OWN.clientSecret]);
  assert.throws(() => c.start("u-a", dataDir, {}), /YouTube app keys .* Set up/);
});

test("API: a user saves their own Google app; the client id and secret go together; a new client disconnects YouTube", async (t) => {
  const s = await twoUsers(t);
  const me = (await (await s.get("/api/auth/me", s.amy)).json()) as { userId: string };
  // A user other than the owner can't connect with the app's client (E16).
  assert.match(decodeURIComponent((await s.get("/api/youtube/connect", s.amy)).headers.get("location") ?? ""), /YouTube app keys/);

  const keys = (values: Record<string, string | null>, who = s.amy) => s.post("/api/connections/keys", { values }, who);
  assert.equal((await keys({ YT_CLIENT_ID: OWN.clientId })).status, 400); // secret missing
  assert.equal((await keys({ YT_CLIENT_ID: OWN.clientId, YT_CLIENT_SECRET: null })).status, 400); // one saved, one removed
  assert.match((await (await keys({ YT_API_KEY: "bad" })).json()).error, /AIza/);
  assert.match((await (await keys({ SMTP_PASS: "x" })).json()).error, /isn't a key/);
  assert.equal((await keys({ YT_CLIENT_ID: "111-bossclient.apps.googleusercontent.com", YT_CLIENT_SECRET: OWN.clientSecret }, s.boss)).status, 200); // the owner saves theirs the same way
  assert.equal((await keys({ YT_CLIENT_ID: OWN.clientId, YT_CLIENT_SECRET: OWN.clientSecret, YT_API_KEY: OWN.apiKey })).status, 200);

  // Connected with their own client; a new client disconnects YouTube (the token belongs to the old one).
  const g = new URL((await s.get("/api/youtube/connect", s.amy)).headers.get("location")!);
  assert.equal(g.searchParams.get("client_id"), OWN.clientId);
  await fetch(`${s.base}/api/youtube/callback?state=${g.searchParams.get("state")}&code=c1`, { redirect: "manual" });
  assert.equal((await (await s.get("/api/state", s.amy)).json()).connections.youtubeLogin, true);
  const other = "123-otherclient.apps.googleusercontent.com";
  const changed = await keys({ YT_CLIENT_ID: other, YT_CLIENT_SECRET: OWN.clientSecret });
  assert.match((await changed.json()).message, /connect YouTube again/);
  const st = await (await s.get("/api/state", s.amy)).json();
  assert.deepEqual(st.google.own, { oauth: true, apiKey: true });
  assert.equal(st.connections.youtubeLogin, false);
  assert.deepEqual(st.secrets.keys.map((k: { name: string }) => k.name).sort(), ["YT_API_KEY", "YT_CLIENT_ID", "YT_CLIENT_SECRET"]);
  assert.ok(!JSON.stringify(st.secrets).includes(OWN.clientSecret)); // masked
  assert.equal((await s.post("/api/secret?name=YT_CLIENT_SECRET", {}, s.amy)).status, 200); // their own, on this computer
  const bossState = await (await s.get("/api/state", s.boss)).json();
  assert.deepEqual([bossState.google.own.oauth, bossState.secrets.keys.map((k: { name: string }) => k.name).sort()], [true, ["YT_CLIENT_ID", "YT_CLIENT_SECRET"]]); // only the owner's own

  // Their jobs get their keys: connecting started "seed" (their Shorts) with their own API key.
  assert.deepEqual(s.spawned.at(-1)!.args, ["seed"]);
  assert.equal(s.spawned.at(-1)!.env.YT_API_KEY, OWN.apiKey);
  assert.equal(s.spawned.at(-1)!.env.SHORTS_USER_ID, me.userId);

  const removed = await keys({ YT_CLIENT_ID: null, YT_CLIENT_SECRET: null, YT_API_KEY: null });
  assert.match((await removed.json()).message, /^Removed/);
  const back = await (await s.get("/api/state", s.amy)).json();
  assert.deepEqual([back.google.own, back.secrets.keys], [{ oauth: false, apiKey: false }, []]);
  // Removing one key keeps the others.
  await keys({ TELEGRAM_CHAT_ID: "555", YT_API_KEY: OWN.apiKey });
  await keys({ TELEGRAM_CHAT_ID: null });
  assert.equal((await (await s.get("/api/state", s.amy)).json()).google.own.apiKey, true);
});

// ---------- E16: each user's own AI key and choice ----------

test("API: a user picks their AI; without its key no video starts (the message names it); the owner's .env never serves them", async (t) => {
  const s = await twoUsers(t);
  const profile = { section: "channel", values: { channel: "Amy", handle: "@amy", niche: "tech", audience: "devs", description: "x" } };
  assert.equal((await s.post("/api/profile", profile, s.amy)).status, 200);
  const ai = async (who = s.amy) => (await (await s.get("/api/state", who)).json()).ai;
  assert.deepEqual([(await ai()).provider, (await ai()).missing], ["claude", "Add your Claude API key in Set up"]);
  assert.equal((await ai(s.boss)).missing, "Add your Claude API key in Set up"); // the owner too (E16)
  const gen = await s.post("/api/generate", { prompt: "x" }, s.amy);
  assert.deepEqual([gen.status, (await gen.json()).error], [400, "Add your Claude API key in Set up"]);
  assert.equal((await s.post("/api/cmd?c=plan", {}, s.amy)).status, 400);

  assert.equal((await s.post("/api/settings", { provider: "openai", openaiModel: "gpt-5.4" }, s.amy)).status, 200);
  assert.deepEqual([(await ai()).provider, (await ai()).models.openai, (await ai()).missing], ["openai", "gpt-5.4", "Add your OpenAI API key in Set up"]);
  assert.equal((await ai(s.boss)).provider, "claude"); // the choice is Amy's only
  assert.equal((await s.post("/api/connections/keys", { values: { OPENAI_API_KEY: "sk-ant-wrong-kind-of-key-abcdef" } }, s.amy)).status, 400);
  assert.equal((await s.post("/api/connections/keys", { values: { OPENAI_API_KEY: "sk-proj-amy-abcdefghijklmnopqrstuv" } }, s.amy)).status, 200);
  assert.equal((await ai()).missing, null);
  const st = await (await s.get("/api/state", s.amy)).json();
  assert.deepEqual(st.secrets.keys.map((k: { name: string }) => k.name), ["OPENAI_API_KEY"]);
  assert.ok(!JSON.stringify(st).includes("amy-abcdefghijklmnop")); // masked
  assert.equal((await s.post("/api/generate", { prompt: "tokens" }, s.amy)).status, 202);
  const job = s.spawned.at(-1)!.env;
  assert.deepEqual([job.OPENAI_API_KEY, job.ANTHROPIC_API_KEY, job.SHORTS_OWN_KEYS], ["sk-proj-amy-abcdefghijklmnopqrstuv", undefined, "1"]);
});

test("users: the owner's .env keys are copied into their saved keys once; a removed one never comes back (E16)", async (t) => {
  const r = root(t);
  const dir = memoryDirectory("owner", "boss@example.com");
  const env = { SECRETS_KEY: KEY, YT_API_KEY: OWN.apiKey, ANTHROPIC_API_KEY: "sk-ant-api03-owner-abcdefghijklmnopqrstu", TELEGRAM_BOT_TOKEN: "not-a-token", PATH: "/bin" };
  const users = createUsers({ root: r, dir, ownerId: "owner", ownerStore: createStore(r), env });
  const said = await users.importOwnerKeys();
  assert.match(said, /copied your YT_API_KEY, ANTHROPIC_API_KEY from .env into MongoDB/);
  assert.match(said, /not copied, they don't look right: TELEGRAM_BOT_TOKEN/);
  assert.deepEqual((await users.ownKeys("owner")).sort(), ["ANTHROPIC_API_KEY", "YT_API_KEY"]); // the marker isn't a key
  assert.ok(!JSON.stringify(await dir.secrets("owner")).includes(OWN.apiKey)); // sealed
  const boss = await users.forEmail("boss@example.com");
  const e = await users.envFor(boss);
  assert.deepEqual([e.YT_API_KEY, e.ANTHROPIC_API_KEY, e.TELEGRAM_BOT_TOKEN, e.SHORTS_OWN_KEYS], [OWN.apiKey, env.ANTHROPIC_API_KEY, undefined, "1"]);
  assert.ok(!("_ENV_IMPORTED" in e));

  // Removed in Connections: a restart doesn't copy it again from .env.
  await users.saveSecret("owner", "YT_API_KEY", null);
  assert.equal(await users.importOwnerKeys(), "");
  assert.deepEqual(await users.ownKeys("owner"), ["ANTHROPIC_API_KEY"]);

  // A key name added after the first copy (the Google voice, before it was a user key) is copied once, then never again.
  const voice = "AIzaSyVOICE-owner-key-abcdefghijklmnop1";
  await dir.setEnvImported("owner", new Date(), ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "YT_CLIENT_ID", "YT_CLIENT_SECRET", "YT_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]);
  const later = createUsers({ root: r, dir, ownerId: "owner", ownerStore: createStore(r), env: { ...env, GOOGLE_TTS_API_KEY: voice } });
  assert.match(await later.importOwnerKeys(), /copied your GOOGLE_TTS_API_KEY from .env/);
  assert.equal((await later.envFor(boss)).GOOGLE_TTS_API_KEY, voice);
  assert.equal((await later.envFor(boss)).YT_API_KEY, undefined); // the removed one stays removed
  await later.saveSecret("owner", "GOOGLE_TTS_API_KEY", null);
  assert.equal(await later.importOwnerKeys(), "");

  // E18: the same for the Fish Audio key: a record made before E18 (its eight names) gets it copied once.
  const fish = "fish-owner-key-0123456789abcdefgh";
  await dir.setEnvImported("owner", new Date(), ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "YT_CLIENT_ID", "YT_CLIENT_SECRET", "YT_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GOOGLE_TTS_API_KEY"]);
  const withFish = createUsers({ root: r, dir, ownerId: "owner", ownerStore: createStore(r), env: { ...env, FISH_AUDIO_API_KEY: fish } });
  assert.match(await withFish.importOwnerKeys(), /copied your FISH_AUDIO_API_KEY from .env/);
  assert.equal((await withFish.envFor(boss)).FISH_AUDIO_API_KEY, fish);
  assert.equal(await withFish.importOwnerKeys(), "");

  // Other users never get the owner's keys from the import.
  const amy = await users.forEmail("amy@example.com");
  assert.deepEqual([(await users.envFor(amy)).ANTHROPIC_API_KEY, await users.ownKeys(amy.userId)], [undefined, []]);

  // Without SECRETS_KEY nothing is copied, and it says why.
  const plain = createUsers({ root: r, dir: memoryDirectory("owner", "boss@example.com"), ownerId: "owner", ownerStore: createStore(r), env: { YT_API_KEY: OWN.apiKey } });
  assert.match(await plain.importOwnerKeys(), /SECRETS_KEY isn't set/);
});

test("API, the line for the server (E17): a second user's video waits, one per user, can be cancelled, and starts by itself", async (t) => {
  const s = await twoUsers(t);
  const claude = (who: string) => ({ values: { ANTHROPIC_API_KEY: `sk-ant-api03-${who}-abcdefghijklmnopqrstuv` } });
  assert.equal((await s.post("/api/connections/keys", claude("boss"), s.boss)).status, 200);
  assert.equal((await s.post("/api/connections/keys", claude("amy"), s.amy)).status, 200);
  await (await s.users.forEmail("amy@example.com")).store.updateConfig((raw) => void (raw.channel = "Amy's channel"));
  const waiting = async (cookie: string) => (await (await s.get("/api/state", cookie)).json()).waiting;

  // The owner's video is being made; Amy's waits, 1st in line.
  assert.equal((await s.post("/api/generate", { prompt: "tokens" }, s.boss)).status, 202);
  const bossJob = s.spawned.at(-1)!;
  const queued = await s.post("/api/generate", { prompt: "rag" }, s.amy);
  assert.equal(queued.status, 202);
  assert.deepEqual(await queued.json(), { message: "Waiting in line (1st): it starts by itself when the server is free", queued: 1 });
  assert.equal(s.spawned.length, 1); // nothing started for Amy yet
  assert.deepEqual({ ...(await waiting(s.amy)), since: "-" }, { cmd: "run", place: 1, since: "-", topic: "rag" });
  assert.equal(await waiting(s.boss), null);

  // One waiting video per user; cancel takes it out; cancelling nothing says so.
  const twice = await s.post("/api/cmd?c=plan", {}, s.amy);
  assert.deepEqual([twice.status, (await twice.json()).error], [409, "You already have a video waiting in line: cancel it or wait for it"]);
  assert.equal((await s.post("/api/queue/cancel", {}, s.amy)).status, 200);
  assert.equal(await waiting(s.amy), null);
  assert.equal((await s.post("/api/queue/cancel", {}, s.amy)).status, 400);

  // Waiting again, then the owner's video ends: Amy's starts by itself, with her own folder and keys.
  const again = await s.post("/api/cmd?c=plan", {}, s.amy);
  assert.deepEqual(await again.json(), { started: "plan", queued: 1 });
  bossJob.child.emit("exit", 0);
  await new Promise((d) => setTimeout(d, 20));
  const amyJob = s.spawned.at(-1)!;
  assert.deepEqual([amyJob.args, amyJob.env.ANTHROPIC_API_KEY], [["plan"], "sk-ant-api03-amy-abcdefghijklmnopqrstuv"]);
  assert.notEqual(amyJob.env.SHORTS_USER_ID, "owner");
  assert.equal(await waiting(s.amy), null);
  assert.equal((await (await s.get("/api/state", s.amy)).json()).job.cmd, "plan");

  // While Amy's video is made, the owner's next one waits behind it (the owner gets no skip).
  const owner = await s.post("/api/generate", {}, s.boss);
  assert.equal((await owner.json()).queued, 1);
});

test("API, daily video quota (E24): limit 1 by default, 429 DAILY_QUOTA_EXCEEDED, refunds, the owner has none; jobs carry it", async (t) => {
  const s = await twoUsers(t);
  assert.equal((await s.post("/api/connections/keys", { values: { ANTHROPIC_API_KEY: "sk-ant-api03-amy-abcdefghijklmnopqrstuv" } }, s.amy)).status, 200);
  const amy = await s.users.forEmail("amy@example.com");
  await amy.store.updateConfig((raw) => void (raw.channel = "Amy's channel"));
  const quota = async (cookie: string) => (await (await s.get("/api/state", cookie)).json()).dailyVideos;
  const q0 = await quota(s.amy);
  assert.deepEqual([q0.used, q0.limit, q0.remaining, q0.unlimited], [0, 1, 1, false]);
  assert.ok(Date.parse(q0.resetsAt) > Date.now());
  assert.deepEqual([(await quota(s.boss)).limit, (await quota(s.boss)).unlimited], [null, true]);

  assert.equal((await s.post("/api/generate", {}, s.amy)).status, 202);
  assert.deepEqual([s.spawned.at(-1)!.env.SHORTS_DAILY_VIDEOS, s.spawned.at(-1)!.env.SHORTS_QUOTA_TZ], ["1", "Asia/Kolkata"]);
  const first = amy.store.runState(amy.store.today()); // the job made its run
  first.startedAt = new Date().toISOString();
  first.save();
  s.spawned.at(-1)!.child.emit("exit", 0);
  await new Promise((d) => setTimeout(d, 20));
  const refused = await s.post("/api/generate", {}, s.amy);
  const body = await refused.json();
  assert.deepEqual([refused.status, body.code, body.limit, body.used], [429, "DAILY_QUOTA_EXCEEDED", 1, 1]);
  assert.match(body.error, /you can create 1 video per day\. It resets at 12:00 AM IST/);

  // A video that failed before it was made (an AI or server error) gives the day back.
  first.failed = "script";
  first.save();
  assert.equal((await quota(s.amy)).used, 0);
  first.failed = null;
  first.done = ["research", "script", "video"];
  first.save();
  assert.equal((await quota(s.amy)).used, 1);
  assert.equal((await s.users.envFor(await s.users.forEmail("boss@example.com"))).SHORTS_DAILY_VIDEOS, "none");

  // Admin: only the owner; a new limit, a reset and a new default work at once, and each is audited.
  assert.equal((await s.get("/api/admin/users", s.amy)).status, 403);
  assert.equal((await s.post("/api/admin/quota", { userId: amy.userId, daily: 3 }, s.amy)).status, 403);
  assert.equal((await s.post("/api/admin/quota/default", { defaultDaily: 5 }, s.amy)).status, 403);
  const list = await (await s.get("/api/admin/users", s.boss)).json();
  assert.deepEqual(list.users.map((u: { email: string; used: number; limit: number | null }) => [u.email, u.used, u.limit]), [["boss@example.com", 0, null], ["amy@example.com", 1, 1]]);
  assert.equal((await s.post("/api/admin/quota", { userId: amy.userId, daily: 3 }, s.boss)).status, 200);
  assert.equal((await quota(s.amy)).limit, 3);
  assert.equal((await s.post("/api/generate", {}, s.amy)).status, 202);
  assert.equal(s.spawned.at(-1)!.env.SHORTS_DAILY_VIDEOS, "3"); // the job carries the new limit at once
  s.spawned.at(-1)!.child.emit("exit", 0);
  assert.equal((await s.post("/api/admin/quota", { userId: amy.userId, reset: true }, s.boss)).status, 200);
  assert.equal((await quota(s.amy)).used, 0);
  assert.equal((await s.post("/api/admin/quota", { userId: amy.userId, daily: -1 }, s.boss)).status, 400);
  assert.equal((await s.post("/api/admin/quota", { userId: "nobody", daily: 2 }, s.boss)).status, 404);
  assert.equal((await s.post("/api/admin/quota", { userId: amy.userId, daily: null }, s.boss)).status, 200);
  assert.equal((await s.post("/api/admin/quota/default", { defaultDaily: 2 }, s.boss)).status, 200);
  assert.equal((await quota(s.amy)).limit, 2);
  assert.equal((await s.post("/api/admin/quota", { userId: amy.userId, unlimited: true }, s.boss)).status, 200);
  assert.equal((await quota(s.amy)).limit, null);
  const after = await (await s.get("/api/admin/users", s.boss)).json();
  assert.equal(after.defaultDaily, 2);
  assert.deepEqual(after.audit.map((a: { by: string; user: string; field: string; from: string; to: string }) => [a.by, a.user, a.field, a.from, a.to]).slice(0, 3), [
    ["boss@example.com", "amy@example.com", "unlimited", "false", "true"],
    ["boss@example.com", "everyone", "defaultDaily", "default", "2"],
    ["boss@example.com", "amy@example.com", "daily", "3", "default"],
  ]);
});

test("users: run locally (npm run dashboard), Claude uses this computer's login, not a key; the hosted image never does", async (t) => {
  const r = root(t);
  const base = { ANTHROPIC_API_KEY: "sk-ant-owner", CLAUDE_CODE_OAUTH_TOKEN: "owner-login", PATH: "/bin", SECRETS_KEY: KEY, SHORTS_LOCAL: "1" };
  const dir = memoryDirectory("owner", "boss@example.com");
  const users = createUsers({ root: r, dir, ownerId: "owner", ownerStore: createStore(r), env: base });
  const boss = await users.forEmail("boss@example.com");
  await users.saveSecret("owner", "ANTHROPIC_API_KEY", "sk-ant-api03-saved-owner-key-abcdefghij");
  const env = await users.envFor(boss);
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, "owner-login"); // the login stays
  assert.equal(needKey({ ...env, ANTHROPIC_API_KEY: undefined }, "claude"), null); // no key needed
  assert.equal(needKey({ ...env, OPENAI_API_KEY: undefined }, "openai"), "Add your OpenAI API key in Set up"); // OpenAI still needs its key
  const c = claudeEnv(env);
  assert.deepEqual([c.ANTHROPIC_API_KEY, c.CLAUDE_CODE_OAUTH_TOKEN, c.SHORTS_LOCAL], [undefined, "owner-login", undefined]); // claude never sees the key

  // The deployed image (NODE_ENV=production): SHORTS_LOCAL changes nothing, every user runs on their own key.
  const hosted = createUsers({ root: r, dir, ownerId: "owner", ownerStore: createStore(r), env: { ...base, NODE_ENV: "production" } });
  const henv = await hosted.envFor(boss);
  assert.equal(henv.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  assert.equal(claudeEnv(henv).ANTHROPIC_API_KEY, "sk-ant-api03-saved-owner-key-abcdefghij");
  assert.equal(needKey({ ...henv, ANTHROPIC_API_KEY: undefined }, "claude"), "Add your Claude API key in Set up");
  assert.equal(claudeLoginHere({ SHORTS_LOCAL: "1", NODE_ENV: "production" }), false);
  assert.equal(claudeLoginHere({}), false);
});

test("the site's shared YouTube app (E19): used when a user has none, their own wins, the SHARED_ names never reach a job", async (t) => {
  const r = root(t);
  const dir = memoryDirectory("owner", "boss@example.com");
  const env = { SECRETS_KEY: KEY, SHARED_YT_CLIENT_ID: "site-id.apps.googleusercontent.com", SHARED_YT_CLIENT_SECRET: "site-secret", SHARED_YT_API_KEY: "AIza-site-key", PATH: "/bin" };
  const users = createUsers({ root: r, dir, ownerId: "owner", ownerStore: createStore(r), env });
  const amy = await users.forEmail("amy@example.com");
  const e = await users.envFor(amy);
  assert.deepEqual([e.YT_CLIENT_ID, e.YT_CLIENT_SECRET, e.YT_API_KEY, e.SHORTS_YT_APP, e.SHORTS_YT_KEY], ["site-id.apps.googleusercontent.com", "site-secret", "AIza-site-key", "shared", "shared"]);
  assert.ok(!Object.keys(e).some((k) => k.startsWith("SHARED_")), "no SHARED_ name in a job");
  assert.ok(!JSON.stringify(claudeEnv(e)).includes("site-secret")); // Claude never sees it

  // Their own app wins; their own API key alone keeps the site's OAuth app.
  await users.saveSecret(amy.userId, "YT_API_KEY", "AIza-amy-own-key");
  const k = await users.envFor(amy);
  assert.deepEqual([k.YT_API_KEY, k.SHORTS_YT_KEY, k.YT_CLIENT_ID, k.SHORTS_YT_APP], ["AIza-amy-own-key", undefined, "site-id.apps.googleusercontent.com", "shared"]);
  await users.saveSecret(amy.userId, "YT_CLIENT_ID", OWN.clientId);
  await users.saveSecret(amy.userId, "YT_CLIENT_SECRET", OWN.clientSecret);
  const o = await users.envFor(amy);
  assert.deepEqual([o.YT_CLIENT_ID, o.YT_CLIENT_SECRET, o.SHORTS_YT_APP], [OWN.clientId, OWN.clientSecret, "own"]);

  // No shared app on this server: nothing filled in, as before.
  const plain = createUsers({ root: r, dir, ownerId: "owner", ownerStore: createStore(r), env: { SECRETS_KEY: KEY } });
  const p = await plain.envFor(await plain.forEmail("bob@example.com"));
  assert.deepEqual([p.YT_CLIENT_ID, p.YT_API_KEY, p.SHORTS_YT_APP], [undefined, undefined, undefined]);
});

test("Connect YouTube on the site's app: works with no keys; the token remembers its app; another app asks to reconnect (E19)", async (t) => {
  const r = root(t);
  const dataDir = join(r, "data", "users", "u-a");
  const c = createConnect({ env: {}, fetch: google });
  const shared = { YT_CLIENT_ID: "site-id", YT_CLIENT_SECRET: "site-secret" };
  const url = new URL(c.start("u-a", dataDir, shared));
  assert.equal(url.searchParams.get("client_id"), "site-id");
  await c.finish(new URLSearchParams({ state: url.searchParams.get("state")!, code: "c" }));
  assert.equal(JSON.parse(readFileSync(tokenPath(dataDir), "utf8")).clientId, "site-id");
  assert.equal(tokenFits(dataDir, "site-id"), true);
  assert.equal(tokenFits(dataDir, "own-id"), false); // connections() then says not connected
  await assert.rejects(createYtAuth({ clientId: "own-id", clientSecret: "x", dataDir, fetch: google }).accessToken(), /made with another Google app: press Connect YouTube again/);
  writeFileSync(tokenPath(dataDir), JSON.stringify({ refresh_token: "old", scope: "s", created: "x" })); // an older token: no clientId
  assert.equal(tokenFits(dataDir, "anything"), true);
});

// ---------- S19.5: the YouTube token in MongoDB ----------

test("S19.5: Connect YouTube keeps the token sealed in the user's document, never a file; jobs get it sealed; Disconnect wipes it", async (t) => {
  const s = await twoUsers(t);
  const amyId = (await s.users.forEmail("amy@example.com")).userId;
  const amyDir = userDataDir(s.r, amyId, "owner");
  await s.post("/api/connections/keys", { values: { YT_CLIENT_ID: OWN.clientId, YT_CLIENT_SECRET: OWN.clientSecret } }, s.amy);
  const start = new URL((await s.get("/api/youtube/connect", s.amy)).headers.get("location")!);
  const back = await fetch(`${s.base}/api/youtube/callback?state=${start.searchParams.get("state")}&code=c1`, { redirect: "manual" });
  assert.equal(back.headers.get("location"), "/dashboard/profile?youtube=connected");
  assert.ok(!existsSync(tokenPath(amyDir)), "no token file on disk");
  const sealed = (await s.dir.secrets(amyId))[TOKEN_SECRET]!;
  assert.ok(sealed && !sealed.includes("refresh_token"), "stored sealed, the refresh token isn't readable");
  assert.equal(JSON.parse(secretBox({ SECRETS_KEY: KEY })!.open(sealed)).refresh_token, "r1");
  assert.deepEqual((await s.users.ownKeys(amyId)).sort(), ["YT_CLIENT_ID", "YT_CLIENT_SECRET"], "the token is never listed as one of the user's keys");
  const st = await (await s.get("/api/state", s.amy)).text();
  assert.ok(JSON.parse(st).connections.youtubeLogin);
  assert.ok(!st.includes(sealed) && !st.includes("refresh_token"), "never in /api/state");
  // A job gets it sealed and opens it itself; the owner and other users never get it.
  const job = await s.users.envFor(await s.users.forEmail("amy@example.com"));
  assert.equal(job[TOKEN_ENV], sealed);
  assert.equal(loadToken(amyDir, job)?.refresh_token, "r1");
  const yt = createYtAuth({ clientId: OWN.clientId, clientSecret: OWN.clientSecret, dataDir: amyDir, env: job, fetch: google });
  assert.ok(yt.loggedIn());
  assert.equal(await yt.accessToken(), "a2");
  assert.equal((await s.users.envFor(await s.users.forEmail("boss@example.com")))[TOKEN_ENV], undefined);
  // Disconnect: removed from the document, and the next request's env no longer carries it.
  assert.equal((await s.post("/api/youtube/disconnect", {}, s.amy)).status, 200);
  assert.equal((await s.dir.secrets(amyId))[TOKEN_SECRET], undefined);
  assert.equal((await (await s.get("/api/state", s.amy)).json()).connections.youtubeLogin, false);
});

test("S19.5: a token file from before moves into MongoDB once (sealed) and the file is deleted; another user's env token never leaks", async (t) => {
  const r = root(t);
  const dir = memoryDirectory("owner", "boss@example.com");
  const users = createUsers({ root: r, dir, ownerId: "owner", ownerStore: createStore(r), env: { SECRETS_KEY: KEY, [TOKEN_ENV]: "the-cli's-own" } });
  const a = await users.forEmail("a@example.com");
  mkdirSync(a.store.dataDir, { recursive: true });
  writeToken(a.store.dataDir, { refresh_token: "old-r", scope: SCOPES.join(" "), created: "2026-12-01T00:00:00.000Z", clientId: "cid" }, {});
  const env = await users.envFor(a);
  assert.ok(!existsSync(tokenPath(a.store.dataDir)), "the file is gone");
  assert.equal(env[TOKEN_ENV], (await dir.secrets(a.userId))[TOKEN_SECRET]);
  assert.equal(loadToken(a.store.dataDir, env)?.refresh_token, "old-r");
  assert.equal((await users.envFor(a))[TOKEN_ENV], env[TOKEN_ENV], "moved once; the same sealed token after");
  // b has no connection: the parent's SHORTS_YT_TOKEN is never passed on.
  assert.equal((await users.envFor(await users.forEmail("b@example.com")))[TOKEN_ENV], undefined);
  // A file sealed with another SECRETS_KEY is left alone (Connect YouTube makes a new one), without failing.
  const c = await users.forEmail("c@example.com");
  mkdirSync(c.store.dataDir, { recursive: true });
  writeToken(c.store.dataDir, { refresh_token: "x", scope: "", created: "" }, { SECRETS_KEY: "z".repeat(40) });
  assert.equal((await users.envFor(c))[TOKEN_ENV], undefined);
  assert.ok(existsSync(tokenPath(c.store.dataDir)));
  // Without SECRETS_KEY nothing moves: the file stays the place (login off, local).
  const plain = createUsers({ root: r, dir, ownerId: "owner", ownerStore: createStore(r), env: {} });
  assert.equal(plain.tokens("u-x", r), null);
});

// ---------- #24: security hardening ----------

test("#24 IDOR: another user's run, video or admin data is never reachable by its id", async (t) => {
  const s = await twoUsers(t);
  // The owner's run 2026-12-04 (e05) exists; Amy names it directly.
  const state = (await (await s.get("/api/state?date=2026-12-04", s.amy)).json()) as { run: unknown; runs: string[] };
  assert.deepEqual([state.run, state.runs], [null, []]);
  for (const path of ["/api/retry?run=2026-12-04", "/api/review?run=2026-12-04"]) assert.equal((await s.post(path, {}, s.amy)).status, 404, path);
  const videos = (await (await s.get("/api/videos", s.amy)).json()) as { videos: unknown[] };
  assert.deepEqual(videos.videos, []);
  const drafts = JSON.stringify(await (await s.get("/api/drafts?month=2026-12", s.amy)).json());
  assert.doesNotMatch(drafts, /e05/);
  assert.equal((await s.get("/api/admin/users", s.amy)).status, 403);
  assert.equal((await s.post("/api/admin/quota", { email: "amy@example.com", daily: 99 }, s.amy)).status, 403);
  // Mass assignment: settings take only their own fields.
  await s.post("/api/settings", { language: "english", owner: true, userId: "owner", quota: { unlimited: true } }, s.amy);
  const me = (await (await s.get("/api/auth/me", s.amy)).json()) as { owner: boolean; userId: string };
  assert.equal(me.owner, false);
  assert.notEqual(me.userId, "owner");
});

test("E34 (issue #46): only the owner of a video can download it; a link made for one user never works for another", async (t) => {
  const s = await twoUsers(t);
  const runFile = join(s.r, "data", "runs", "2026-12-04.json");
  const run = JSON.parse(readFileSync(runFile, "utf8"));
  Object.assign(run, { render: { mp4: join(s.r, "video", "out", "e05-owners-video.mp4") }, meta: { title: "Owner's video", description: "d", hashtags: ["#x"], tags: ["x"] } });
  writeFileSync(runFile, JSON.stringify(run));
  // Amy names the owner's video directly: not found.
  assert.equal((await s.get("/api/download/info?run=2026-12-04", s.amy)).status, 404);
  assert.equal((await s.post("/api/download/link?run=2026-12-04&kind=video", {}, s.amy)).status, 404);
  // The owner's own link works for the owner only.
  const link = (await (await s.post("/api/download/link?run=2026-12-04&kind=video", {}, s.boss)).json()) as { url: string };
  assert.equal(await (await s.get(link.url, s.boss)).text(), "owner's");
  assert.equal((await s.get(link.url, s.amy)).status, 404);
  assert.equal((await fetch(s.base + link.url)).status, 401); // and never without a session
});

test("#24 the per-address sign-in limit uses the proxy's X-Forwarded-For, so one visitor can't block everyone", async (t) => {
  const s = await twoUsers(t);
  const ask = (ip: string, n: number) =>
    fetch(`${s.base}/api/auth/request`, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ email: `user${n}@example.com` }) });
  const codes: number[] = [];
  for (let i = 0; i < 11; i++) codes.push((await ask("203.0.113.9", i)).status);
  assert.equal(codes.at(-1), 429); // the 11th from one address
  assert.equal((await ask("198.51.100.7", 99)).status, 200); // another visitor still gets a code
  // A spoofed Cloudflare header is ignored unless TRUST_CF_CONNECTING_IP=1.
  const cf = await fetch(`${s.base}/api/auth/request`, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json", "x-forwarded-for": "203.0.113.9", "cf-connecting-ip": "192.0.2.1" }, body: JSON.stringify({ email: "cf@example.com" }) });
  assert.equal(cf.status, 429);
});

test("#24 every API answer carries the security headers; CORS never answers *", async (t) => {
  const s = await twoUsers(t);
  const r = await s.get("/api/state", s.amy);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("x-frame-options"), "DENY");
  assert.match(r.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
  const evil = await fetch(`${s.base}/api/state`, { headers: { cookie: s.amy, origin: "https://evil.example" } });
  assert.equal(evil.headers.get("access-control-allow-origin"), null);
  // A write from another site is refused even with a valid session.
  const csrf = await fetch(`${s.base}/api/ideas`, { method: "POST", headers: { cookie: s.amy, origin: "https://evil.example", "x-shorts-dashboard": "1", "content-type": "application/json" }, body: "{}" });
  assert.equal(csrf.status, 403);
});

test("API, admin model overrides (E37): owner only, ids from the config, audited, the user's own choice back on clear", async (t) => {
  const s = await twoUsers(t);
  const amy = await s.users.forEmail("amy@example.com");
  // Everyone else: 403.
  assert.equal((await s.post("/api/admin/overrides", { userId: amy.userId, llm: { provider: "openai", model: "gpt-6-luna" } }, s.amy)).status, 403);
  const list = await (await s.get("/api/admin/users", s.boss)).json();
  assert.ok(list.options.llm.some((o: { provider: string; model: string }) => o.provider === "openai" && o.model === "gpt-6-luna"));
  const amyRow = list.users.find((u: { email: string }) => u.email === "amy@example.com");
  assert.equal(amyRow.llm.source === "admin", false);
  const ownProvider = amy.store.rawCfg().llm.provider;
  // Only ids in features.yml; an unknown user is 404; nothing sent is 400.
  assert.equal((await s.post("/api/admin/overrides", { userId: amy.userId, llm: { provider: "openai", model: "gpt-404" } }, s.boss)).status, 400);
  assert.equal((await s.post("/api/admin/overrides", { userId: amy.userId, audio: "fish" }, s.boss)).status, 400);
  assert.equal((await s.post("/api/admin/overrides", { userId: "nobody", llm: null }, s.boss)).status, 404);
  assert.equal((await s.post("/api/admin/overrides", { userId: amy.userId }, s.boss)).status, 400);
  // Set: her videos run on it, her own choice is kept apart.
  const set = await s.post("/api/admin/overrides", { userId: amy.userId, llm: { provider: "openai", model: "gpt-6-luna" }, audio: { provider: "kokoro", model: "kokoro-82m" } }, s.boss);
  assert.equal(set.status, 200);
  const u = await s.users.forId(amy.userId);
  assert.deepEqual([u.store.cfg().llm.provider, u.store.cfg().llm.openaiModel, u.store.cfg().video.engine], ["openai", "gpt-6-luna", "kokoro"]);
  assert.equal(u.store.rawCfg().llm.provider, ownProvider);
  const after = await (await s.get("/api/admin/users", s.boss)).json();
  const row = after.users.find((x: { email: string }) => x.email === "amy@example.com");
  assert.deepEqual([row.llm.source, row.llm.provider, row.llm.model, row.audio.source], ["admin", "openai", "gpt-6-luna", "admin"]);
  assert.deepEqual(after.audit.slice(0, 2).map((a: { by: string; user: string; field: string }) => [a.by, a.user, a.field]), [
    ["boss@example.com", "amy@example.com", "llm"],
    ["boss@example.com", "amy@example.com", "audio"],
  ]);
  // Clear: her own choice is back exactly.
  assert.equal((await s.post("/api/admin/overrides", { userId: amy.userId, llm: null }, s.boss)).status, 200);
  const v = await s.users.forId(amy.userId);
  assert.equal(v.store.cfg().llm.provider, ownProvider);
  assert.equal(v.store.cfg().video.engine, "kokoro"); // the audio override stays
  const last = await (await s.get("/api/admin/users", s.boss)).json();
  assert.equal(last.audit[0].field, "llm cleared");
});

test("API, 3D Gadget Showcase (E38): image upload, the gadget on Create, and the spec review", async (t) => {
  const s = await twoUsers(t);
  assert.equal((await s.post("/api/connections/keys", { values: { ANTHROPIC_API_KEY: "sk-ant-api03-amy-abcdefghijklmnopqrstuv" } }, s.amy)).status, 200);
  const amy = await s.users.forEmail("amy@example.com");
  await amy.store.updateConfig((raw) => void (raw.channel = "Amy Tech"));
  const upload = (body: Uint8Array, type: string) =>
    fetch(s.base + "/api/gadget/image", { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": type, cookie: s.amy }, body: new Blob([new Uint8Array(body)], { type }) });
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  assert.equal((await upload(png, "image/gif")).status, 415);
  assert.equal((await upload(new Uint8Array([1, 2, 3, 4]), "image/png")).status, 415); // not a PNG inside
  const up = await upload(png, "image/png");
  assert.equal(up.status, 201);
  const { id } = await up.json();
  assert.match(id, /^[a-f0-9]{16}\.png$/);

  // Create with the template: the gadget is required; its image must exist; the job gets it as one argv item.
  assert.equal((await s.post("/api/generate", { template: "gadget-3d-showcase" }, s.amy)).status, 400);
  assert.equal((await s.post("/api/generate", { template: "gadget-3d-showcase", gadget: { name: "Nova X1", images: ["0123456789abcdef.png"] } }, s.amy)).status, 400);
  const made = await s.post("/api/generate", { prompt: "Nova X1", template: "gadget-3d-showcase", gadget: { name: "Nova X1", focus: "battery", images: [id] } }, s.amy);
  assert.equal(made.status, 202);
  const args = s.spawned.at(-1)!.args as string[];
  assert.deepEqual(JSON.parse(args[args.indexOf("--gadget") + 1]!), { name: "Nova X1", focus: "battery", images: [id] });
  s.spawned.at(-1)!.child.emit("exit", 0);

  // The spec review: only a run that waits for it; 4–8 specs; then the video goes on.
  const run = amy.store.runState(amy.store.newRunId());
  run.gadget = { name: "Nova X1", specs: [], review: { status: "waiting", at: "2026-12-19T10:00:00.000Z" } };
  run.save();
  const spec = (n: number) => ({ name: `Spec ${n}`, value: `${n}00 mAh`, area: "battery", source: "" });
  assert.equal((await s.post(`/api/specs/review?run=${run.date}`, { featured: [spec(1), spec(2)] }, s.amy)).status, 400);
  assert.equal((await s.post(`/api/specs/review?run=${run.date}`, { featured: [1, 2, 3, 4].map(spec).map((x) => ({ ...x, source: "http://x" })) }, s.amy)).status, 400);
  assert.equal((await s.post(`/api/specs/review?run=${run.date}`, { featured: [1, 2, 3, 4].map(spec) }, s.boss)).status, 404); // not the boss's run
  const ok = await s.post(`/api/specs/review?run=${run.date}`, { featured: [1, 2, 3, 4].map(spec) }, s.amy);
  assert.equal(ok.status, 202);
  const after = (await s.users.forId(amy.userId)).store.runState(run.date);
  assert.deepEqual([(after.gadget as { review: { status: string } }).review.status, (after.gadget as { featured: unknown[] }).featured.length], ["approved", 4]);
  assert.deepEqual(s.spawned.at(-1)!.args.slice(-3), ["run", "--run", run.date]);
  assert.equal((await s.post(`/api/specs/review?run=${run.date}`, { featured: [1, 2, 3, 4].map(spec) }, s.amy)).status, 400); // not waiting any more
});

test("S19.10: only Google's 'removed or expired' answer counts as the user ending the connection", () => {
  assert.equal(connectionRemoved(new Error("Your YouTube connection expired or was removed: press Connect YouTube again (Profile)")), true);
  assert.equal(connectionRemoved(new Error("Google token request failed: invalid_client")), false);
  assert.equal(connectionRemoved(new Error("fetch failed")), false);
});

test("S19.11: Delete profile removes the user's records, folders and session; never the owner; needs DELETE typed", async (t) => {
  const s = await twoUsers(t);
  const me = (await (await s.get("/api/auth/me", s.amy)).json()) as { userId: string };
  assert.equal((await s.post("/api/ideas", { date: "2026-12-04", text: "Amy's idea" }, s.amy)).status, 200);
  const amyDir = join(s.r, "data", "users", me.userId);
  assert.ok(existsSync(amyDir));
  assert.equal((await s.post("/api/connections/keys", { values: { TELEGRAM_BOT_TOKEN: "123456789:AAH-abcdefghijklmnopqrstuvwxyz012345", TELEGRAM_CHAT_ID: "555" } }, s.amy)).status, 200);

  assert.equal((await s.post("/api/account/delete", { confirm: "DELETE" }, s.boss)).status, 403);
  assert.equal((await s.post("/api/account/delete", { confirm: "yes" }, s.amy)).status, 400);
  const r = await s.post("/api/account/delete", { confirm: "DELETE" }, s.amy);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("set-cookie") ?? "", /Max-Age=0/i);
  assert.ok(!existsSync(amyDir), "the data folder is gone");
  assert.deepEqual(await s.dir.secrets(me.userId), {}, "the keys are gone");
  assert.equal(await s.dir.loadConfig(me.userId), null, "the profile is gone");
  assert.ok(!(await s.dir.accounts()).some((a) => a.userId === me.userId));
  assert.equal((await s.get("/api/state", s.amy)).status, 401, "signed out");
  assert.equal((await s.get("/api/state", s.boss)).status, 200, "the owner goes on");
});
