// Instagram connect (#124): the Meta calls (mocked), the state check, the personal-account guidance, and no token in answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { authUrl, cleanCode, fetchProfile, isProfessional, InstagramError, exchangeCode } from "../src/lib/instagram.ts";
import { createInstagramConnect, type IgConnection, type IgVault } from "../src/lib/igconnect.ts";

const env = { IG_APP_ID: "app-1", IG_APP_SECRET: "secret-1", IG_REDIRECT_URL: "https://example.test/api/instagram/callback" };

function fakeFetch(routes: Record<string, () => Response>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    if (!key) throw new Error(`unexpected call ${url.split("?")[0]}`);
    return routes[key]!();
  }) as typeof fetch;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function memoryVault(): IgVault & { value: IgConnection | null } {
  const v = {
    value: null as IgConnection | null,
    async load() {
      return v.value;
    },
    async save(c: IgConnection) {
      v.value = c;
    },
    async remove() {
      v.value = null;
    },
  };
  return v;
}

test("authUrl asks only for the two publishing scopes and carries state", () => {
  const u = new URL(authUrl({ clientId: "app-1", redirectUri: "https://x/cb", state: "st" }));
  assert.equal(u.origin + u.pathname, "https://www.instagram.com/oauth/authorize");
  assert.equal(u.searchParams.get("scope"), "instagram_business_basic,instagram_business_content_publish");
  assert.equal(u.searchParams.get("state"), "st");
  assert.equal(u.searchParams.get("response_type"), "code");
});

test("cleanCode drops the '#_' Instagram appends", () => {
  assert.equal(cleanCode("abc123#_"), "abc123");
  assert.equal(cleanCode("abc123"), "abc123");
});

test("only Business and Creator accounts are professional", () => {
  assert.equal(isProfessional({ accountType: "BUSINESS" }), true);
  assert.equal(isProfessional({ accountType: "MEDIA_CREATOR" }), true);
  assert.equal(isProfessional({ accountType: "PERSONAL" }), false);
  assert.equal(isProfessional({ accountType: "" }), false);
});

test("a Meta error becomes a readable InstagramError without the token", async () => {
  const f = fakeFetch({ "https://api.instagram.com/oauth/access_token": () => json({ error_message: "Invalid code" }, 400) });
  await assert.rejects(exchangeCode({ clientId: "a", clientSecret: "b", redirectUri: "https://x", code: "zzz", fetch: f }), (e: unknown) => {
    assert.ok(e instanceof InstagramError);
    assert.equal(e.code, "AUTH");
    assert.match(e.message, /Invalid code/);
    return true;
  });
});

test("fetchProfile reads the account and its type", async () => {
  const f = fakeFetch({ "https://graph.instagram.com/v23.0/me": () => json({ user_id: 42, username: "maker", account_type: "MEDIA_CREATOR", profile_picture_url: "https://cdn.test/p.jpg" }) });
  const p = await fetchProfile("tok", f);
  assert.deepEqual(p, { id: "42", username: "maker", accountType: "MEDIA_CREATOR", avatar: "https://cdn.test/p.jpg" });
});

test("connect: state is checked, the token is saved, and a personal account gets the switch steps", async () => {
  let n = 0;
  const f = fakeFetch({
    "https://api.instagram.com/oauth/access_token": () => json({ data: [{ access_token: "short", user_id: 7 }] }),
    "https://graph.instagram.com/v23.0/access_token": () => json({ access_token: "long", expires_in: 5184000 }),
    "https://graph.instagram.com/v23.0/me": () => json({ user_id: 7, username: "pro", account_type: n++ ? "PERSONAL" : "BUSINESS" }),
  });
  const vault = memoryVault();
  const ig = createInstagramConnect({ env, fetch: f, now: () => 1_000_000 });
  const to = new URL(ig.start("u1"));
  const state = to.searchParams.get("state")!;

  await assert.rejects(ig.finish(new URLSearchParams({ state: "forged", code: "c" }), () => vault), /expired/);

  const done = await ig.finish(new URLSearchParams({ state, code: "c" }), () => vault);
  assert.equal(done.userId, "u1");
  assert.equal(vault.value?.token, "long");
  assert.equal(vault.value?.username, "pro");
  assert.equal(vault.value?.expiresAt, new Date(1_000_000 + 5184000 * 1000).toISOString());

  const again = ig.start("u1");
  const state2 = new URL(again).searchParams.get("state")!;
  await assert.rejects(ig.finish(new URLSearchParams({ state: state2, code: "c" }), () => vault), (e: unknown) => e instanceof InstagramError && e.code === "NOT_PROFESSIONAL" && /Switch to a professional account/.test(e.message));
});

test("connect refuses to start without the site's Instagram app, and without a vault it stores nothing", async () => {
  assert.throws(() => createInstagramConnect({ env: {} }).start("u1"), /isn't available right now/);
  const f = fakeFetch({
    "https://api.instagram.com/oauth/access_token": () => json({ data: [{ access_token: "s", user_id: 1 }] }),
    "https://graph.instagram.com/v23.0/access_token": () => json({ access_token: "l", expires_in: 60 }),
    "https://graph.instagram.com/v23.0/me": () => json({ user_id: 1, username: "b", account_type: "BUSINESS" }),
  });
  const ig = createInstagramConnect({ env, fetch: f });
  const state = new URL(ig.start("u1")).searchParams.get("state")!;
  await assert.rejects(ig.finish(new URLSearchParams({ state, code: "c" }), () => null), /SECRETS_KEY/);
});
