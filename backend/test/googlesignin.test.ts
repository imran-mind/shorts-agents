// S46.2 (#163): the checks on Google's answer, and that the same email opens the same account.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuth, memoryAuthStore } from "../src/lib/auth.ts";
import { createGoogleSignIn, GOOGLE_COOKIE } from "../src/lib/googlesignin.ts";

const NOW = new Date("2026-12-26T00:00:00Z");
function setup(change: Record<string, unknown> = {}) {
  let nonce = "";
  const g = createGoogleSignIn({
    env: { GOOGLE_SIGNIN_CLIENT_ID: "me", GOOGLE_SIGNIN_CLIENT_SECRET: "s" },
    now: () => NOW,
    fetch: (async () => Response.json({ id_token: `x.${Buffer.from(JSON.stringify({ iss: "https://accounts.google.com", aud: "me", exp: NOW.getTime() / 1000 + 60, nonce, email: "Amy@Example.com", email_verified: true, ...change })).toString("base64url")}.y` })) as typeof fetch,
  });
  const s = g.start();
  const [state, n] = new RegExp(`${GOOGLE_COOKIE}=([^;]+)`).exec(s.cookie)![1]!.split(".") as [string, string];
  nonce = n;
  return { g, cookie: `${GOOGLE_COOKIE}=${state}.${n}`, query: new URLSearchParams({ state, code: "c" }), url: s.url };
}

test("google: a good answer gives the email; scopes are name, email and photo only", async () => {
  const s = setup();
  assert.equal(await s.g.finish(s.cookie, s.query), "Amy@Example.com");
  assert.equal(new URL(s.url).searchParams.get("scope"), "openid email profile");
});

test("google: wrong state, nonce, audience, issuer, expiry or an unverified email is refused", async () => {
  for (const change of [{ aud: "other" }, { iss: "https://evil.example" }, { exp: 1 }, { nonce: "no" }, { email_verified: false }]) {
    const s = setup(change);
    await assert.rejects(s.g.finish(s.cookie, s.query), Error, JSON.stringify(change));
  }
  const s = setup();
  await assert.rejects(s.g.finish(s.cookie, new URLSearchParams({ state: "wrong", code: "c" })));
  await assert.rejects(s.g.finish(undefined, s.query));
});

test("google: the same email is the same account, new only once", async () => {
  const auth = createAuth({ store: memoryAuthStore(), send: async () => {} });
  const first = await auth.signInVerified("Amy@Example.com", "t");
  const again = await auth.signInVerified("amy@example.com", "t");
  assert.deepEqual([first.isNew, again.isNew, again.email], [true, false, "amy@example.com"]);
});
