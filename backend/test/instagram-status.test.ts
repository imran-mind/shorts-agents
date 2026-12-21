// Instagram status, refresh and disconnect (#125): green only after a real call, refresh when due, reconnect on refusal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { disconnectInstagram, igStatus, refreshIfDue, type IgConnection, type IgVault } from "../src/lib/igconnect.ts";

const DAY = 24 * 60 * 60_000;
const NOW = Date.parse("2026-12-01T00:00:00Z");
const conn = (over: Partial<IgConnection> = {}): IgConnection => ({
  igUserId: "7",
  username: "maker",
  accountType: "BUSINESS",
  avatar: null,
  token: "tok-1",
  expiresAt: new Date(NOW + 50 * DAY).toISOString(),
  connectedAt: new Date(NOW - 10 * DAY).toISOString(),
  ...over,
});

function vaultOf(initial: IgConnection | null) {
  const v = {
    value: initial as IgConnection | null,
    saves: 0,
    async load() {
      return v.value;
    },
    async save(c: IgConnection) {
      v.saves++;
      v.value = c;
    },
    async remove() {
      v.value = null;
    },
  };
  return v as IgVault & { value: IgConnection | null; saves: number };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ok = (): typeof fetch => (async () => json({ user_id: 7, username: "maker", account_type: "BUSINESS" })) as typeof fetch;
const refused = (): typeof fetch => (async () => json({ error: { message: "Session has expired" } }, 400)) as typeof fetch;
const down = (): typeof fetch => (async () => json({ error_message: "try later" }, 503)) as typeof fetch;

test("status: none without a connection; connected only after a real profile call", async () => {
  assert.equal((await igStatus(vaultOf(null), { now: NOW, fetch: ok() })).status, "none");
  const r = await igStatus(vaultOf(conn()), { now: NOW, fetch: ok() });
  assert.deepEqual(r, { status: "connected", username: "maker", avatar: null });
});

test("status: an expired token is reconnect, with no call made", async () => {
  const v = vaultOf(conn({ expiresAt: new Date(NOW - 1000).toISOString() }));
  const r = await igStatus(v, { now: NOW, fetch: (() => {
    throw new Error("must not call");
  }) as typeof fetch });
  assert.equal(r.status, "reconnect");
});

test("status: a refused token flags the connection; Instagram down is unreachable, not green", async () => {
  const v = vaultOf(conn());
  assert.equal((await igStatus(v, { now: NOW, fetch: refused() })).status, "reconnect");
  assert.equal(v.value?.needsReconnect, true);
  assert.equal((await igStatus(vaultOf(conn()), { now: NOW, fetch: down() })).status, "unreachable");
});

test("refresh: a token a few days old and near expiry is extended; a fresh one is left alone", async () => {
  const fresh = vaultOf(conn({ connectedAt: new Date(NOW - 1000).toISOString() }));
  assert.equal(await refreshIfDue(fresh, { now: NOW, fetch: (() => { throw new Error("no call"); }) as typeof fetch }), "skipped");

  const due = vaultOf(conn({ connectedAt: new Date(NOW - 45 * DAY).toISOString(), expiresAt: new Date(NOW + 10 * DAY).toISOString() }));
  const f = (async () => json({ access_token: "tok-2", expires_in: 60 * 24 * 60 * 60 })) as typeof fetch;
  assert.equal(await refreshIfDue(due, { now: NOW, fetch: f }), "refreshed");
  assert.equal(due.value?.token, "tok-2");
  assert.equal(due.value?.expiresAt, new Date(NOW + 60 * DAY).toISOString());
});

test("refresh: a refused refresh flags reconnect; nothing is saved as the token", async () => {
  const v = vaultOf(conn({ connectedAt: new Date(NOW - 45 * DAY).toISOString(), expiresAt: new Date(NOW + 10 * DAY).toISOString() }));
  assert.equal(await refreshIfDue(v, { now: NOW, fetch: refused() }), "needs-reconnect");
  assert.equal(v.value?.token, "tok-1");
  assert.equal(v.value?.needsReconnect, true);
});

test("disconnect forgets the connection (no token left to publish with)", async () => {
  const v = vaultOf(conn());
  await disconnectInstagram(v);
  assert.equal(v.value, null);
  assert.equal(await igStatus(v, { now: NOW, fetch: ok() }).then((r) => r.status), "none");
});
