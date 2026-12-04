import { test } from "node:test";
import assert from "node:assert/strict";
import { backoffMs, retryAfterMs, retryableStatus, retrying } from "../src/lib/retry.ts";
import { failureText } from "../src/pipeline.ts";

const fake = (script: (number | Error)[]) => {
  const calls: string[] = [];
  const f = (async (_url: unknown, init?: RequestInit) => {
    calls.push(init?.method ?? "GET");
    const next = script.shift();
    if (next instanceof Error) throw next;
    return new Response("x", { status: next ?? 200, headers: next === 429 ? { "retry-after": "2" } : {} });
  }) as typeof fetch;
  return { f, calls };
};
const quiet = () => {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void waits.push(ms) };
};

test("retryable: 429 always; 5xx for reads (and writes only when allowed); never 4xx", () => {
  assert.equal(retryableStatus(429, "POST"), true);
  assert.equal(retryableStatus(503, "GET"), true);
  assert.equal(retryableStatus(503, "PUT"), true);
  assert.equal(retryableStatus(503, "POST"), false);
  assert.equal(retryableStatus(503, "POST", true), true);
  assert.equal(retryableStatus(403, "GET"), false);
  assert.equal(retryableStatus(400, "GET"), false);
});

test("Retry-After seconds or date; backoff doubles with a cap", () => {
  assert.equal(retryAfterMs("3"), 3000);
  assert.equal(retryAfterMs(new Date(10_000).toUTCString(), 4000), 6000);
  assert.equal(retryAfterMs(null), null);
  assert.deepEqual([1, 2, 3, 4].map((a) => backoffMs(a, 1000, 5000)), [1000, 2000, 4000, 5000]);
});

test("GET: network error then 500 then 200 → three tries, backoff waits", async () => {
  const { f, calls } = fake([new TypeError("fetch failed"), 500, 200]);
  const q = quiet();
  const res = await retrying(f, { sleep: q.sleep })("https://x");
  assert.equal(res.status, 200);
  assert.equal(calls.length, 3);
  assert.deepEqual(q.waits, [1000, 2000]);
});

test("gives up after `tries` and returns the last response", async () => {
  const { f, calls } = fake([502, 502, 502, 200]);
  const res = await retrying(f, { sleep: quiet().sleep })("https://x");
  assert.equal(res.status, 502);
  assert.equal(calls.length, 3);
});

test("POST: a 5xx or network error isn't repeated (could duplicate a reply); 429 is, after Retry-After", async () => {
  const a = fake([500]);
  assert.equal((await retrying(a.f, { sleep: quiet().sleep })("https://x", { method: "POST" })).status, 500);
  assert.equal(a.calls.length, 1);
  const b = fake([new TypeError("reset")]);
  await assert.rejects(retrying(b.f, { sleep: quiet().sleep })("https://x", { method: "POST" }), /reset/);
  assert.equal(b.calls.length, 1);
  const c = fake([429, 200]);
  const q = quiet();
  assert.equal((await retrying(c.f, { sleep: q.sleep })("https://x", { method: "POST" })).status, 200);
  assert.deepEqual(q.waits, [2000]);
  const d = fake([500, 200]);
  assert.equal((await retrying(d.f, { sleep: quiet().sleep, retryWrites: true })("https://x", { method: "POST" })).status, 200);
});

test("4xx is returned at once", async () => {
  const { f, calls } = fake([403]);
  assert.equal((await retrying(f, { sleep: quiet().sleep })("https://x")).status, 403);
  assert.equal(calls.length, 1);
});

test("failure text: the step, the error, its fix command, and how to resume", () => {
  const text = failureText("publish", "YouTube login missing: run `npx tsx src/cli.ts login`", "2026-12-04");
  assert.equal(
    text,
    [
      'Shorts Agent stopped at "publish" (run 2026-12-04):',
      "YouTube login missing: run `npx tsx src/cli.ts login`",
      "Fix: npx tsx src/cli.ts login",
      "Then resume with: npx tsx src/cli.ts run",
      "Or redo only this step: npx tsx src/cli.ts step publish",
    ].join("\n"),
  );
  assert.doesNotMatch(failureText("video", "render crashed", "x"), /Fix:/);
});
