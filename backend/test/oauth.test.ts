import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { authUrl, createAuth, login, missingScopes, pkce, SCOPES, tokenPath } from "../src/lib/oauth.ts";

const GRANTED = SCOPES.join(" ");

function googleFake(responses: Record<string, unknown>[]) {
  const bodies: Record<string, string>[] = [];
  const realFetch = globalThis.fetch;
  const fake = (async (url: string | URL, init?: RequestInit) => {
    if (!String(url).startsWith("https://oauth2.googleapis.com/")) return realFetch(url, init);
    bodies.push(Object.fromEntries(new URLSearchParams(String(init?.body))));
    const r = responses.shift() ?? { error: "unexpected" };
    return new Response(JSON.stringify(r), { status: "error" in r ? 400 : 200 });
  }) as typeof fetch;
  return { fake, bodies };
}

function dir(t: TestContext) {
  const d = mkdtempSync(join(tmpdir(), "shorts-oauth-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}

test("consent URL asks for exactly the three scopes, offline, with PKCE and state", () => {
  const { challenge, verifier } = pkce();
  assert.ok(verifier.length >= 43 && !/[+/=]/.test(challenge));
  const u = new URL(authUrl("cid", "http://127.0.0.1:5555", "st", challenge));
  assert.equal(u.searchParams.get("scope"), GRANTED);
  assert.deepEqual([u.searchParams.get("access_type"), u.searchParams.get("prompt"), u.searchParams.get("state"), u.searchParams.get("code_challenge_method")], ["offline", "consent", "st", "S256"]);
  assert.equal(u.searchParams.get("redirect_uri"), "http://127.0.0.1:5555");
  assert.deepEqual(missingScopes(SCOPES.slice(0, 2).join(" ")).map((s) => s.split("/").at(-1)), ["yt-analytics.readonly"]);
});

test("login: the loopback server checks state, exchanges the code and saves the refresh token", async (t) => {
  const dataDir = dir(t);
  const google = googleFake([{ access_token: "a", refresh_token: "r1", scope: GRANTED, expires_in: 3600 }]);
  let opened = "";
  const done = login({ clientId: "cid", clientSecret: "sec", dataDir, fetch: google.fake }, { open: (u) => (opened = u), log: () => {} });
  while (!opened) await new Promise((r) => setTimeout(r, 10));
  const u = new URL(opened);
  const redirect = u.searchParams.get("redirect_uri") as string;
  assert.match(redirect, /^http:\/\/127\.0\.0\.1:\d+$/);
  const wrong = await fetch(`${redirect}/?code=x&state=wrong`);
  assert.equal(wrong.status, 400);
  const ok = await fetch(`${redirect}/?code=the-code&state=${u.searchParams.get("state")}`);
  assert.match(await ok.text(), /signed in to YouTube/);
  const token = await done;
  assert.equal(token.refresh_token, "r1");
  assert.equal(JSON.parse(readFileSync(tokenPath(dataDir), "utf8")).refresh_token, "r1");
  assert.equal(google.bodies[0]?.code, "the-code");
  assert.equal(google.bodies[0]?.grant_type, "authorization_code");
  assert.ok(google.bodies[0]?.code_verifier);
});

test("login refuses partial permissions", async (t) => {
  const dataDir = dir(t);
  const google = googleFake([{ refresh_token: "r", scope: SCOPES[0] }]);
  let opened = "";
  const done = login({ clientId: "c", clientSecret: "s", dataDir, fetch: google.fake }, { open: (u) => (opened = u), log: () => {} });
  done.catch(() => {}); // checked below
  while (!opened) await new Promise((r) => setTimeout(r, 10));
  const u = new URL(opened);
  await fetch(`${u.searchParams.get("redirect_uri")}/?code=c&state=${u.searchParams.get("state")}`);
  await assert.rejects(done, /Not all permissions were granted \(missing: youtube.force-ssl, yt-analytics.readonly\)/);
  assert.equal(existsSync(tokenPath(dataDir)), false);
});

test("access tokens are refreshed on demand, cached, and a revoked login says to log in again", async (t) => {
  const dataDir = dir(t);
  let clock = 0;
  const google = googleFake([{ access_token: "AT1", expires_in: 3600 }, { access_token: "AT2", expires_in: 3600 }, { error: "invalid_grant" }]);
  const auth = createAuth({ clientId: "c", clientSecret: "s", dataDir, fetch: google.fake, now: () => clock });
  await assert.rejects(auth.accessToken(), /YouTube isn't connected: press Connect YouTube/);
  const { writeJSON } = await import("../src/lib/store.ts");
  writeJSON(tokenPath(dataDir), { refresh_token: "r1", scope: GRANTED, created: "x" });
  assert.equal(await auth.accessToken(), "AT1");
  assert.equal(await auth.accessToken(), "AT1"); // cached
  clock += 3600_000;
  assert.equal(await auth.accessToken(), "AT2"); // expired: refreshed
  assert.equal(google.bodies[0]?.grant_type, "refresh_token");
  clock += 3600_000;
  await assert.rejects(auth.accessToken(), /expired or was removed: press Connect YouTube again/);
});

test("without the OAuth client in .env, a clear error", async (t) => {
  assert.throws(() => login({ dataDir: dir(t) }), /No YouTube app to sign in with: add your own in Profile → Connections/);
});
