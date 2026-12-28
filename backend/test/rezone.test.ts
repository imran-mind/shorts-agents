import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "../src/api/types.ts";
import { rezone } from "../src/lib/rezone.ts";

test("E58 S58.7: a new time zone keeps the moment; drafts stay", () => {
  const post = { status: "scheduled", day: "2030-01-10", times: { x: "20:00" }, zone: "Asia/Kolkata", version: 1 } as unknown as AppPost;
  const got = rezone(post, "Asia/Kolkata", "Pacific/Auckland")!;
  assert.deepEqual([got.day, got.times.x, got.zone, got.version], ["2030-01-11", "03:30", "Pacific/Auckland", 2]);
  assert.equal(rezone({ ...post, status: "draft" }, "UTC", "Europe/London"), null);
});
