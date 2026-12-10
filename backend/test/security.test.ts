// #24 (security): the rate limiter, the client address, safe error text and the security log.
import assert from "node:assert/strict";
import { test } from "node:test";
import { clientIp } from "../src/api/server.ts";
import { createLimiter } from "../src/lib/ratelimit.ts";
import { maskEmail, publicError, secLog, setSecSink } from "../src/lib/seclog.ts";

test("createLimiter: a sliding window per key", () => {
  const l = createLimiter(3, 60_000);
  assert.deepEqual([l.hit("a", 0), l.hit("a", 1), l.hit("a", 2), l.hit("a", 3)], [true, true, true, false]);
  assert.equal(l.hit("b", 3), true);
  assert.equal(l.retryAfter("a", 3), 60);
  assert.equal(l.hit("a", 60_001), true); // the first one left the window
});

test("clientIp: proxies on this machine pass the visitor's address; the internet can't choose its own", () => {
  const req = (remoteAddress: string, headers: Record<string, string> = {}) => ({ headers, socket: { remoteAddress } });
  assert.equal(clientIp(req("127.0.0.1", { "x-forwarded-for": "203.0.113.9" })), "203.0.113.9");
  assert.equal(clientIp(req("127.0.0.1", { "x-forwarded-for": "1.1.1.1, 203.0.113.9" })), "203.0.113.9"); // the proxy's own entry
  assert.equal(clientIp(req("198.51.100.1", { "x-forwarded-for": "203.0.113.9" })), "198.51.100.1"); // not from a local proxy
  assert.equal(clientIp(req("127.0.0.1", { "cf-connecting-ip": "192.0.2.1" })), "127.0.0.1");
  assert.equal(clientIp(req("127.0.0.1", { "cf-connecting-ip": "192.0.2.1" }), true), "192.0.2.1");
  assert.equal(clientIp(req("127.0.0.1", { "x-forwarded-for": "<script>" })), "127.0.0.1");
});

test("publicError and maskEmail: no paths, stacks or whole emails", () => {
  assert.equal(publicError("ENOENT: no such file, open '/app/backend/data/runs/x.json'\n    at Object.openSync"), "ENOENT: no such file, open '[path]'");
  assert.equal(maskEmail("Amy@Example.com"), "a***@example.com");
  assert.equal(maskEmail({ $ne: "" }), undefined);
  const lines: string[] = [];
  setSecSink((l) => lines.push(l));
  secLog("login.failed", { ip: "203.0.113.9", email: maskEmail("amy@example.com"), skip: undefined });
  const e = JSON.parse(lines[0]!) as Record<string, unknown>;
  assert.deepEqual([e.security, e.ip, e.email, "skip" in e], ["login.failed", "203.0.113.9", "a***@example.com", false]);
});
