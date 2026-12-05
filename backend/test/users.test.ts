import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { applyChannel, createDashboard, episodeOfFile } from "../src/api/server.ts";
import { createAuth, memoryAuthStore } from "../src/lib/auth.ts";
import { SCOPES, tokenPath } from "../src/lib/oauth.ts";
import { checkSecret, secretBox } from "../src/lib/secrets.ts";
import { createStore, dataDirFromEnv, ROOT } from "../src/lib/store.ts";
import { allDataDirs, busyJobs, createUsers, memoryDirectory, newUserConfig, userDataDir } from "../src/lib/users.ts";
import { createConnect, myChannel } from "../src/lib/ytconnect.ts";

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
  const c = newUserConfig(base, "u-abc");
  assert.deepEqual([c.channel, c.handle, c.niche, c.description, c.audience], ["", "", "", "", ""]);
  assert.deepEqual([c.research.searches, c.research.channels, c.reply.guideLink], [[], [], ""]);
  assert.equal(c.archive.root, "../archive/users/u-abc");
  assert.equal(c.language, base.language); // app settings kept
  assert.equal(base.channel.length > 0, true); // the owner's config is untouched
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

test("users: the owner email is the owner; others get their own store; jobs never get the owner's Telegram", async (t) => {
  const r = root(t);
  const ownerStore = createStore(r);
  const dir = memoryDirectory("owner", "boss@example.com");
  const users = createUsers({ root: r, dir, ownerId: "owner", ownerStore, env: { TELEGRAM_BOT_TOKEN: "owner-bot", TELEGRAM_CHAT_ID: "1", YT_API_KEY: "app", SECRETS_KEY: KEY } });
  const boss = await users.forEmail("boss@example.com");
  assert.deepEqual([boss.userId, boss.owner, boss.store === ownerStore], ["owner", true, true]);
  const a = await users.forEmail("a@example.com");
  assert.match(a.userId, /^u-[a-z0-9]{8}$/);
  assert.equal(a.owner, false);
  assert.equal(a.store.dataDir, join(r, "data", "users", a.userId));
  assert.equal(a.store.cfg().channel, "");
  assert.equal((await users.forEmail("a@example.com")).userId, a.userId); // the same user next time

  const envA = await users.envFor(a);
  assert.deepEqual([envA.TELEGRAM_BOT_TOKEN, envA.YT_API_KEY, envA.SHORTS_USER_ID, envA.SHORTS_DATA_DIR], [undefined, "app", a.userId, a.store.dataDir]);
  await users.saveSecret(a.userId, "TELEGRAM_BOT_TOKEN", "a-bot");
  assert.equal((await users.envFor(a)).TELEGRAM_BOT_TOKEN, "a-bot");
  assert.equal((await users.envFor(boss)).TELEGRAM_BOT_TOKEN, "owner-bot");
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
  const raw: Record<string, unknown> = { channel: "", handle: "", description: "", reply: { guideLink: "" } };
  applyChannel(raw, { id: "UC1", title: "My Channel", handle: "@mine", description: "About me", avatar: "https://yt3.ggpht.com/a.jpg", subscribers: 10, videoCount: 3 });
  assert.deepEqual(raw, { channel: "My Channel", handle: "@mine", channelId: "UC1", avatar: "https://yt3.ggpht.com/a.jpg", description: "About me", reply: { guideLink: "https://www.youtube.com/@mine" } });
  const mine: Record<string, unknown> = { channel: "x", handle: "@old", description: "Mine", avatar: "old", reply: { guideLink: "https://x.y" } };
  applyChannel(mine, { id: "UC1", title: "T", handle: "", description: "theirs", avatar: null, subscribers: null, videoCount: 0 });
  assert.deepEqual([mine.handle, mine.description, mine.avatar, (mine.reply as { guideLink: string }).guideLink], ["@old", "Mine", undefined, "https://x.y"]);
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
  await c.disconnect(dataDir);
  assert.ok(!existsSync(tokenPath(dataDir)));
  assert.throws(() => createConnect({ env: {} }).start("u-a", dataDir), /YT_CLIENT_ID/);
  assert.equal(await myChannel("t", (async () => Response.json({ items: [] })) as unknown as typeof fetch), null);
});

// ---------- Two users through the API ----------

async function twoUsers(t: TestContext) {
  const r = root(t);
  mkdirSync(join(r, "video", "out"), { recursive: true });
  writeFileSync(join(r, "video", "out", "e05-owners-video.mp4"), "owner's");
  const ownerStore = createStore(r);
  const run = ownerStore.runState("2026-12-04");
  run.episode = "e05";
  run.save();
  const env = { SECRETS_KEY: KEY, YT_CLIENT_ID: "cid", YT_CLIENT_SECRET: "cs", TELEGRAM_BOT_TOKEN: "owner-bot", TELEGRAM_CHAT_ID: "1" };
  const users = createUsers({ root: r, dir: memoryDirectory("owner", "boss@example.com"), ownerId: "owner", ownerStore, env });
  let n = 0;
  const codes = ["111111", "222222"];
  const auth = createAuth({ store: memoryAuthStore(), send: async () => {}, newCode: () => codes[n++ % 2]! });
  const spawned: { args: string[]; env: NodeJS.ProcessEnv }[] = [];
  const { EventEmitter } = await import("node:events");
  const spawnCli = (args: string[], _log: string, e: NodeJS.ProcessEnv) => (spawned.push({ args, env: e }), Object.assign(new EventEmitter(), { pid: 1 }) as never);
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
  return { r, base, boss, amy, get, post, spawned };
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
  assert.deepEqual(amyState.google, { own: { oauth: false, apiKey: false }, redirectUri: "http://127.0.0.1:4789/api/youtube/callback" });
  assert.equal(amyState.connections.telegram, false); // never the owner's bot

  assert.equal((await s.post("/api/ideas", { date: "2026-12-10", text: "Amy's idea" }, s.amy)).status, 200);
  assert.equal((await (await s.get("/api/state", s.amy)).json()).ideas.length, 1);
  assert.ok(!(await (await s.get("/api/state", s.boss)).json()).ideas.some((i: { text: string }) => i.text === "Amy's idea"));
  assert.ok(existsSync(join(s.r, "data", "users", me.userId, "ideas.json")));

  const video = `/media?p=${encodeURIComponent(join(s.r, "video", "out", "e05-owners-video.mp4"))}`;
  assert.equal((await s.get(video, s.boss)).status, 200);
  assert.equal((await s.get(video, s.amy)).status, 404);
  assert.equal((await s.get(`/media?p=${encodeURIComponent(join(s.r, "data", "runs", "2026-12-04.json"))}`, s.amy)).status, 404);

  assert.equal((await s.post("/api/secret?name=YT_CLIENT_ID", {}, s.amy)).status, 403);
  assert.equal((await s.post("/api/cmd?c=login", {}, s.amy)).status, 403);
  const gen = await s.post("/api/generate", { prompt: "x" }, s.amy);
  assert.equal(gen.status, 400);
  assert.match((await gen.json()).error, /Connect YouTube first/);
});

test("API, two users: jobs run with the user's folder and keys; one video at a time; Telegram saved per user", async (t) => {
  const s = await twoUsers(t);
  const me = (await (await s.get("/api/auth/me", s.amy)).json()) as { userId: string };
  assert.equal((await s.post("/api/connections/telegram", { token: "bad" }, s.amy)).status, 400);
  const saved = await s.post("/api/connections/telegram", { token: "123456789:AAH-abcdefghijklmnopqrstuvwxyz012345", chatId: "555" }, s.amy);
  assert.equal(saved.status, 200);
  assert.equal((await (await s.get("/api/state", s.amy)).json()).connections.telegram, true);

  assert.equal((await s.post("/api/cmd?c=telegram-id", {}, s.amy)).status, 202);
  const job = s.spawned.at(-1)!;
  assert.deepEqual([job.args, job.env.SHORTS_USER_ID, job.env.SHORTS_DATA_DIR, job.env.TELEGRAM_CHAT_ID], [["telegram-id"], me.userId, join(s.r, "data", "users", me.userId), "555"]);
  assert.equal((await (await s.get("/api/state", s.boss)).json()).job, null); // Amy's job isn't the owner's

  assert.equal((await s.post("/api/generate", { prompt: "tokens" }, s.boss)).status, 202);
  assert.equal(s.spawned.at(-1)!.env.SHORTS_USER_ID, "owner");
  assert.equal(s.spawned.at(-1)!.env.TELEGRAM_BOT_TOKEN, "owner-bot");
});

test("API: Connect YouTube redirects to Google and back; the profile fills in from the channel", async (t) => {
  const s = await twoUsers(t);
  const start = await s.get("/api/youtube/connect", s.amy);
  assert.equal(start.status, 302);
  const google = new URL(start.headers.get("location")!);
  assert.equal(google.host, "accounts.google.com");
  const back = await fetch(`${s.base}/api/youtube/callback?state=${google.searchParams.get("state")}&code=c1`, { redirect: "manual" }); // no cookie: Google's redirect
  assert.equal(back.status, 302);
  assert.equal(back.headers.get("location"), "/#/profile?youtube=connected");
  const st = await (await s.get("/api/state", s.amy)).json();
  assert.deepEqual([st.profile.name, st.profile.handle, st.profile.avatar, st.connections.youtubeLogin], ["Second Channel", "@second", "https://yt3.ggpht.com/x.jpg", true]);
  assert.equal((await (await s.get("/api/state", s.boss)).json()).profile.handle, "@imranshaikh0404");
  const bad = await fetch(`${s.base}/api/youtube/callback?state=nope&code=c1`, { redirect: "manual" });
  assert.match(decodeURIComponent(bad.headers.get("location") ?? ""), /#\/profile\?youtube=This YouTube sign-in link has expired/);
  assert.equal((await s.post("/api/youtube/disconnect", {}, s.amy)).status, 200);
  assert.equal((await (await s.get("/api/state", s.amy)).json()).connections.youtubeLogin, false);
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

test("users: a user's own Google keys replace the shared ones for them only; Telegram stays private", async (t) => {
  const r = root(t);
  const dir = memoryDirectory("owner", "boss@example.com");
  const users = createUsers({ root: r, dir, ownerId: "owner", ownerStore: createStore(r), env: { YT_API_KEY: "shared", YT_CLIENT_ID: "shared-id", YT_CLIENT_SECRET: "shared-secret", SECRETS_KEY: KEY } });
  const a = await users.forEmail("a@example.com");
  const b = await users.forEmail("b@example.com");
  await users.saveSecret(a.userId, "YT_CLIENT_ID", OWN.clientId);
  await users.saveSecret(a.userId, "YT_API_KEY", OWN.apiKey);
  const envA = await users.envFor(a);
  assert.deepEqual([envA.YT_CLIENT_ID, envA.YT_CLIENT_SECRET, envA.YT_API_KEY], [OWN.clientId, "shared-secret", OWN.apiKey]);
  const envB = await users.envFor(b);
  assert.deepEqual([envB.YT_CLIENT_ID, envB.YT_API_KEY], ["shared-id", "shared"]);
  assert.deepEqual((await users.ownKeys(a.userId)).sort(), ["YT_API_KEY", "YT_CLIENT_ID"]);
  assert.deepEqual(await users.ownKeys(b.userId), []);
  assert.equal((await users.envFor(await users.forEmail("boss@example.com"))).YT_CLIENT_ID, "shared-id");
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
  assert.throws(() => c.start("u-a", dataDir, {}), /your own on the Connect page/);
});

test("API: a user saves their own Google app; the client id and secret go together; a new client disconnects YouTube", async (t) => {
  const s = await twoUsers(t);
  const me = (await (await s.get("/api/auth/me", s.amy)).json()) as { userId: string };
  // Connected with the shared client first.
  const g = new URL((await s.get("/api/youtube/connect", s.amy)).headers.get("location")!);
  assert.equal(g.searchParams.get("client_id"), "cid");
  await fetch(`${s.base}/api/youtube/callback?state=${g.searchParams.get("state")}&code=c1`, { redirect: "manual" });
  assert.equal((await (await s.get("/api/state", s.amy)).json()).connections.youtubeLogin, true);

  assert.equal((await s.post("/api/connections/google", { clientId: OWN.clientId }, s.amy)).status, 400); // secret missing
  assert.match((await (await s.post("/api/connections/google", { apiKey: "bad" }, s.amy)).json()).error, /AIza/);
  assert.equal((await s.post("/api/connections/google", { clientId: OWN.clientId }, s.boss)).status, 400); // the owner's are in .env
  const saved = await s.post("/api/connections/google", OWN, s.amy);
  assert.equal(saved.status, 200);
  assert.match((await saved.json()).message, /connect YouTube again/);
  const st = await (await s.get("/api/state", s.amy)).json();
  assert.deepEqual(st.google.own, { oauth: true, apiKey: true });
  assert.equal(st.connections.youtubeLogin, false); // the old token belonged to the shared client
  assert.deepEqual(st.secrets.keys.map((k: { name: string }) => k.name).sort(), ["YT_API_KEY", "YT_CLIENT_ID", "YT_CLIENT_SECRET"]);
  assert.ok(!JSON.stringify(st.secrets).includes(OWN.clientSecret)); // masked
  assert.equal((await s.post("/api/secret?name=YT_CLIENT_SECRET", {}, s.amy)).status, 200); // their own, on this computer
  assert.equal((await (await s.get("/api/state", s.boss)).json()).google.own.oauth, false);

  // Connect YouTube now goes to Google with their own client, and their jobs get their keys.
  const own = new URL((await s.get("/api/youtube/connect", s.amy)).headers.get("location")!);
  assert.equal(own.searchParams.get("client_id"), OWN.clientId);
  assert.equal((await s.post("/api/cmd?c=telegram-id", {}, s.amy)).status, 202);
  assert.equal(s.spawned.at(-1)!.env.YT_API_KEY, OWN.apiKey);
  assert.equal(s.spawned.at(-1)!.env.SHORTS_USER_ID, me.userId);

  const removed = await s.post("/api/connections/google", { remove: true }, s.amy);
  assert.match((await removed.json()).message, /shared Google keys/);
  const back = await (await s.get("/api/state", s.amy)).json();
  assert.deepEqual([back.google.own, back.secrets.keys], [{ oauth: false, apiKey: false }, []]);
  // Removing Google keys keeps Telegram, and the reverse.
  await s.post("/api/connections/telegram", { chatId: "555" }, s.amy);
  await s.post("/api/connections/google", { apiKey: OWN.apiKey }, s.amy);
  await s.post("/api/connections/telegram", { remove: true }, s.amy);
  assert.equal((await (await s.get("/api/state", s.amy)).json()).google.own.apiKey, true);
});
