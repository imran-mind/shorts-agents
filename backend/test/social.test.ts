// S52.4, S52.5 (#206, #207): sign in with LinkedIn and X against a fake platform.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSocialConnect, socialState, type SocialConnection, type SocialVault } from "../src/lib/social.ts";

const env = { LINKEDIN_CLIENT_ID: "li", LINKEDIN_CLIENT_SECRET: "s", X_CLIENT_ID: "x", X_CLIENT_SECRET: "s" };
const vault = (): SocialVault & { saved: SocialConnection | null } => {
  const v = { saved: null as SocialConnection | null, load: async () => v.saved, save: async (c: SocialConnection) => void (v.saved = c), remove: async () => void (v.saved = null) };
  return v;
};
let calls: { url: string; body: string }[] = [];
const fake = (async (url: string | URL | Request, init?: RequestInit) => {
  calls.push({ url: String(url), body: String(init?.body ?? "") });
  if (String(url).includes("userinfo")) return Response.json({ sub: "1", name: "Alex" });
  if (String(url).includes("users/me")) return Response.json({ data: { id: "2", username: "alex" } });
  return Response.json({ access_token: "a", refresh_token: "r", expires_in: 5_184_000 });
}) as typeof fetch;

test("LinkedIn: only profile and posting; a wrong state is refused; the account is saved", async () => {
  const c = createSocialConnect({ env, fetch: fake });
  const url = new URL(c.start("u1", "linkedin"));
  assert.equal(url.searchParams.get("scope"), "openid profile w_member_social");
  const v = vault();
  await assert.rejects(c.finish("linkedin", new URLSearchParams({ state: "wrong", code: "c" }), () => v), /expired/);
  await c.finish("linkedin", new URLSearchParams({ state: url.searchParams.get("state")!, code: "c" }), () => v);
  assert.deepEqual(await socialState(env, "linkedin", "u1", v, { now: Date.now() }), { state: "connected", account: "Alex, personal page" });
  assert.equal((await socialState(env, "linkedin", "u1", v, { now: Date.now() + 55 * 86_400_000 })).state, "again");
});

test("X: PKCE, refresh when the token has run out, disconnect revokes and forgets; off without keys", async () => {
  const c = createSocialConnect({ env, fetch: fake });
  const url = new URL(c.start("u1", "x"));
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  const v = vault();
  calls = [];
  await c.finish("x", new URLSearchParams({ state: url.searchParams.get("state")!, code: "c" }), () => v);
  assert.match(calls[0].body, /code_verifier=/);
  assert.equal((await socialState(env, "x", "u1", v, { now: Date.now() + 90 * 86_400_000, fetch: fake })).account, "@alex");
  assert.match(calls.at(-1)!.body, /grant_type=refresh_token/);
  await c.disconnect("x", v);
  assert.equal(v.saved, null);
  assert.match(calls.at(-1)!.url, /revoke/);
  assert.equal((await socialState({ ...env, X_CONNECT: "off" }, "x", "u1", v, { now: 0 })).state, "soon");
});
