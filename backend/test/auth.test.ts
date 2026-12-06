import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createDashboard } from "../src/api/server.ts";
import {
  allowedEmails,
  CODES_PER_HOUR,
  createAuth,
  loginFromEnv,
  memoryAuthStore,
  sessionCookie,
  setCookie,
  sha256,
  type Auth,
} from "../src/lib/auth.ts";
import type { Mail } from "../src/lib/mail.ts";
import { connectDb } from "../src/lib/db.ts";
import { createStore, ROOT } from "../src/lib/store.ts";

/** createAuth with a fake clock, a fake mailer and codes 111111, 222222, … */
function make(allowed: string[] = [], caps: { codesPerDay?: number; newUsersPerDay?: number } = {}) {
  let t = new Date("2026-12-05T10:00:00Z").getTime();
  const sent: Mail[] = [];
  let n = 0;
  const store = memoryAuthStore();
  const auth = createAuth({ store, send: async (m) => void sent.push(m), now: () => new Date(t), newCode: () => String(++n).repeat(6), allowed, ...caps });
  return { auth, store, sent, tick: (seconds: number) => (t += seconds * 1000) };
}

test("a code by email, then a session: only hashes are stored; the code works once", async () => {
  const a = make();
  await a.auth.request("  Me@Example.com ", "1.2.3.4");
  assert.equal(a.sent.length, 1);
  assert.equal(a.sent[0]?.to, "me@example.com");
  assert.match(a.sent[0]?.text ?? "", /111111/);
  const doc = a.store.codes.get("me@example.com")!;
  assert.ok(!JSON.stringify(doc).includes("111111"));
  assert.equal(doc.codeHash, sha256(doc.salt + "111111"));

  const s = await a.auth.verify("me@example.com", " 111 111 ", "Chrome");
  assert.equal(s.email, "me@example.com");
  assert.equal(s.maxAgeSeconds, 30 * 86_400);
  assert.ok(a.store.users.has("me@example.com"));
  assert.ok(!JSON.stringify([...a.store.sessions.values()]).includes(s.token));
  assert.equal(await a.auth.session(s.token), "me@example.com");
  await assert.rejects(a.auth.verify("me@example.com", "111111", "Chrome"), /wrong or has expired/); // used once

  a.tick(31 * 86_400); // sessions last 30 days
  assert.equal(await a.auth.session(s.token), null);
  assert.equal(await a.auth.session("not a token"), null);
  assert.equal(await a.auth.session(undefined), null);
});

test("codes expire after 10 minutes; 5 wrong tries burn a code", async () => {
  const a = make();
  await a.auth.request("me@example.com", "ip");
  a.tick(10 * 60 + 1);
  await assert.rejects(a.auth.verify("me@example.com", "111111", ""), (e: Error & { status?: number }) => e.status === 401);

  a.tick(60);
  await a.auth.request("me@example.com", "ip"); // 222222
  for (let i = 1; i <= 4; i++) await assert.rejects(a.auth.verify("me@example.com", "999999", ""), new RegExp(`${5 - i} tries left`));
  await assert.rejects(a.auth.verify("me@example.com", "999999", ""), /Too many wrong tries/);
  await assert.rejects(a.auth.verify("me@example.com", "222222", ""), /wrong or has expired/); // burned
  await assert.rejects(a.auth.verify("me@example.com", "12345", ""), (e: Error & { status?: number }) => e.status === 400);
  await assert.rejects(a.auth.verify("nope", "123456", ""), /valid email/);
});

test("resend waits 60 s; at most 5 codes an hour per email; 10 requests per 10 minutes per IP", async () => {
  const a = make();
  await a.auth.request("me@example.com", "ip1");
  await assert.rejects(a.auth.request("me@example.com", "ip1"), (e: Error & { status?: number }) => e.status === 429 && /Wait 60 s/.test(e.message));
  for (let i = 1; i < CODES_PER_HOUR; i++) {
    a.tick(61);
    await a.auth.request("me@example.com", `ip-${i}`);
  }
  a.tick(61);
  await assert.rejects(a.auth.request("me@example.com", "ip9"), /try again in an hour/);
  a.tick(3600);
  await a.auth.request("me@example.com", "ip9"); // a new hour

  const b = make();
  for (let i = 0; i < 10; i++) await b.auth.request(`u${i}@example.com`, "same-ip");
  await assert.rejects(b.auth.request("u10@example.com", "same-ip"), /Too many code requests from here/);
  await assert.rejects(b.auth.request("bad", "other-ip"), /valid email/);
});

test("AUTH_ALLOWED_EMAILS: others get the same quiet answer and no email", async () => {
  assert.deepEqual(allowedEmails({ AUTH_ALLOWED_EMAILS: " Me@Example.com, ,you@example.com" }), ["me@example.com", "you@example.com"]);
  assert.deepEqual(allowedEmails({}), []);
  const a = make(["me@example.com"]);
  await a.auth.request("stranger@example.com", "ip");
  assert.equal(a.sent.length, 0);
  await a.auth.request("me@example.com", "ip");
  assert.equal(a.sent.length, 1);
});

test("cookies and loginFromEnv", () => {
  assert.equal(sessionCookie("a=1; shorts_session=abc=; b=2"), "abc=");
  assert.equal(sessionCookie(undefined), undefined);
  assert.equal(setCookie("tok", 60, false), "shorts_session=tok; HttpOnly; SameSite=Strict; Path=/; Max-Age=60");
  assert.match(setCookie("", 0, true), /Max-Age=0; Secure$/);
  assert.match(loginFromEnv({ SMTP_USER: "me@gmail.com", SMTP_PASS: "x" }, null).line, /off \(needs MongoDB/);
  assert.match(loginFromEnv({}, memoryAuthStore()).line, /off \(needs email/);
  const on = loginFromEnv({ SMTP_USER: "me@gmail.com", SMTP_PASS: "x" }, memoryAuthStore());
  assert.ok(on.auth);
  assert.match(on.line, /Login: on \(codes from me@gmail\.com · open to anyone: 50 new users a day · 400 codes a day\)/);
  const capped = loginFromEnv({ SMTP_USER: "me@gmail.com", SMTP_PASS: "x", AUTH_NEW_USERS_PER_DAY: "5", AUTH_CODES_PER_DAY: "nope" }, memoryAuthStore());
  assert.match(capped.line, /open to anyone: 5 new users a day · 400 codes a day/); // a bad value keeps the default
  assert.match(loginFromEnv({ SMTP_USER: "me@gmail.com", SMTP_PASS: "x", AUTH_ALLOWED_EMAILS: "a@b.co" }, memoryAuthStore()).line, /1 allowed email · 400 codes a day/);
});

test("open sign-up (E17): new accounts and codes are capped per day; existing users still sign in; caps reset the next day", async () => {
  const a = make([], { newUsersPerDay: 2, codesPerDay: 100 });
  const join = async (email: string, code: string) => {
    await a.auth.request(email, `ip-${email}`);
    await a.auth.verify(email, code, "ua");
  };
  await join("one@example.com", "111111");
  await join("two@example.com", "222222");
  await assert.rejects(a.auth.request("three@example.com", "ip3"), (e: Error & { status?: number }) => e.status === 429 && /Sign-ups are full for today/.test(e.message));
  a.tick(61);
  await a.auth.request("one@example.com", "ip1"); // an existing user is never held back by the sign-up cap
  a.tick(86_400);
  await a.auth.request("three@example.com", "ip3"); // a new day

  const b = make([], { codesPerDay: 3 });
  for (const e of ["a@x.co", "b@x.co", "c@x.co"]) await b.auth.request(e, `ip-${e}`);
  await assert.rejects(b.auth.request("d@x.co", "ip-d"), /Login codes are paused for today/);
  assert.equal(b.sent.length, 3); // nothing sent past the cap
});

// ---------- The routes ----------

async function server(t: TestContext, auth?: Auth) {
  const root = mkdtempSync(join(tmpdir(), "shorts-auth-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  const s = createDashboard({ store: createStore(root), root, env: {}, ...(auth ? { auth } : {}) });
  await new Promise<void>((done) => s.listen(0, "127.0.0.1", done));
  t.after(() => s.close());
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}
const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("routes, login off: everything open as before; /api/auth/me says off", async (t) => {
  const base = await server(t);
  assert.deepEqual(await (await fetch(`${base}/api/auth/me`)).json(), { enabled: false });
  assert.equal((await fetch(`${base}/api/state`)).status, 200);
  assert.equal((await post(`${base}/api/auth/request`, { email: "me@example.com" })).status, 404);
});

test("routes, login on: 401 without a session; request → verify → cookie → state; logout", async (t) => {
  const a = make();
  const base = await server(t, a.auth);
  assert.deepEqual(await (await fetch(`${base}/api/auth/me`)).json(), { enabled: true });
  for (const path of ["/api/state", "/api/drafts", "/api/log", "/media?p=x"]) {
    const r = await fetch(base + path);
    assert.equal(r.status, 401, path);
    assert.deepEqual(await r.json(), { error: "login required" });
  }
  assert.equal((await post(`${base}/api/generate`, {})).status, 401);
  assert.equal((await fetch(`${base}/api/auth/request`, { method: "POST", body: "{}" })).status, 403); // still needs our header

  assert.equal((await post(`${base}/api/auth/request`, { email: "bad" })).status, 400);
  const sent = await post(`${base}/api/auth/request`, { email: "me@example.com" });
  assert.equal(sent.status, 200);
  assert.match((await sent.json()).message, /Code sent/);
  assert.equal((await post(`${base}/api/auth/request`, { email: "me@example.com" })).status, 429);

  const wrong = await post(`${base}/api/auth/verify`, { email: "me@example.com", code: "000000" });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get("set-cookie"), null);

  const ok = await post(`${base}/api/auth/verify`, { email: "me@example.com", code: "111111" }, { origin: "http://127.0.0.1:4789" });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { message: "Signed in", email: "me@example.com" });
  const cookie = ok.headers.get("set-cookie") ?? "";
  assert.match(cookie, /^shorts_session=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=2592000$/); // no Secure over http
  const jar = { cookie: cookie.split(";")[0]! };

  assert.deepEqual(await (await fetch(`${base}/api/auth/me`, { headers: jar })).json(), { enabled: true, email: "me@example.com", userId: "owner", owner: true });
  assert.equal((await fetch(`${base}/api/state`, { headers: jar })).status, 200);

  const out = await post(`${base}/api/auth/logout`, {}, jar);
  assert.equal(out.status, 200);
  assert.match(out.headers.get("set-cookie") ?? "", /^shorts_session=; .*Max-Age=0/);
  assert.equal((await fetch(`${base}/api/state`, { headers: jar })).status, 401);
});

test("routes: the cookie is Secure when the page is https; a failing email is a 502", async (t) => {
  const a = make();
  const base = await server(t, a.auth);
  await post(`${base}/api/auth/request`, { email: "me@example.com" });
  // An https Origin isn't allowed here, so check the flag directly through the same helper the route uses.
  assert.match(setCookie("t", 1, true), /; Secure$/);

  const failing = createAuth({ store: memoryAuthStore(), send: async () => Promise.reject(new Error("smtp down")) });
  const base2 = await server(t, failing);
  const r = await post(`${base2}/api/auth/request`, { email: "me@example.com" });
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /Couldn't send the email: smtp down/);
});

const TEST_URI = process.env.MONGODB_TEST_URI;
test("MongoDB auth store: codes, users and sessions round trip (hashes only)", { skip: !TEST_URI && "MONGODB_TEST_URI not set" }, async () => {
  const db = (await connectDb({ MONGODB_URI: TEST_URI, MONGODB_DB: `shorts_auth_test_${process.pid}` }))!;
  try {
    let n = 0;
    const auth = createAuth({ store: db.auth, send: async () => {}, newCode: () => String(++n).repeat(6) });
    await auth.request("me@example.com", "ip");
    const s = await auth.verify("me@example.com", "111111", "ua");
    assert.equal(await auth.session(s.token), "me@example.com");
    assert.equal(await db.auth.login("me@example.com", new Date()), false); // the user exists now
    assert.equal(await db.auth.isUser("me@example.com"), true);
    assert.equal(await db.auth.isUser("nobody@example.com"), false);
    // E17: a day's counter stops at its cap, also when bumped at the same moment.
    const results = await Promise.all(Array.from({ length: 6 }, () => db.auth.bump("codes:test", 4)));
    assert.equal(results.filter(Boolean).length, 4);
    assert.equal(await db.auth.count("codes:test"), 4);
    assert.equal(await db.auth.count("codes:other"), 0);
    // The first requests of a day arriving together all count (none is lost to the counter being created).
    assert.deepEqual(await Promise.all(Array.from({ length: 5 }, () => db.auth.bump("codes:fresh", 100))), [true, true, true, true, true]);
    assert.equal(await db.auth.count("codes:fresh"), 5);
    await auth.logout(s.token);
    assert.equal(await auth.session(s.token), null);
  } finally {
    await db.dropDatabase();
    await db.close();
  }
});
