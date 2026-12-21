// Instagram hardening (#131): the media link works only for its own user, video and purpose, and expires.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readLink, signLink } from "../src/lib/downloadpack.ts";

const key = randomBytes(32);
const now = Date.parse("2026-12-21T10:00:00Z");

test("a media link carries its user, video and purpose and nothing else", () => {
  const t = signLink({ u: "u-a", r: "2026-12-20", k: "video", p: "instagram", e: now + 60_000 }, key);
  const c = readLink(t, key, now);
  assert.deepEqual(c, { u: "u-a", r: "2026-12-20", k: "video", p: "instagram", e: now + 60_000 });
});

test("a link signed with another key (another server, or a forged user) is refused", () => {
  const t = signLink({ u: "u-b", r: "2026-12-20", k: "video", p: "instagram", e: now + 60_000 }, randomBytes(32));
  assert.equal(readLink(t, key, now), null);
});

test("an expired media link is refused", () => {
  const t = signLink({ u: "u-a", r: "2026-12-20", k: "video", p: "instagram", e: now - 1 }, key);
  assert.equal(readLink(t, key, now), null);
});

test("a tampered link (user changed in the body) is refused", () => {
  const t = signLink({ u: "u-a", r: "2026-12-20", k: "video", p: "instagram", e: now + 60_000 }, key);
  const [body, sig] = t.split(".");
  const forged = Buffer.from(JSON.stringify({ u: "u-b", r: "2026-12-20", k: "video", p: "instagram", e: now + 60_000 })).toString("base64url");
  assert.equal(readLink(`${forged}.${sig}`, key, now), null);
  assert.ok(body);
});
