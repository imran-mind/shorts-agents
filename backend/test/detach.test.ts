// S52.6 (#208): what Disconnect does to scheduled posts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { detached, onlyFor } from "../src/lib/detach.ts";
import type { AppPost } from "../src/api/types.ts";

const post = (platforms: string[], status = "scheduled") => ({ status, platforms, day: "2027-01-05", times: Object.fromEntries(platforms.map((p) => [p, "09:00"])), detail: null }) as unknown as AppPost;

test("only that platform: back to Drafts, approved; others stay scheduled without it", () => {
  const one = detached(post(["instagram"]), "instagram")!;
  assert.deepEqual([one.status, one.detail], ["draft", "approved"]);
  const two = detached(post(["instagram", "x"]), "instagram")!;
  assert.deepEqual([two.status, two.platforms, Object.keys(two.times)], ["scheduled", ["x"], ["x"]]);
  assert.equal(detached(post(["instagram"], "posted"), "instagram"), null);
  assert.equal(onlyFor([post(["instagram"]), post(["instagram", "x"]), post(["x"])], "instagram"), 1);
});
