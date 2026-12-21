// Instagram formats (#130): 9:16 publishes as it is; 16:9 and out-of-range lengths are refused for Instagram with what to do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { reelProblem } from "../src/lib/instagramFormat.ts";

test("a 9:16 video of a normal length can go to Instagram", () => {
  assert.equal(reelProblem({ layout: "reel", seconds: 45 }), null);
  assert.equal(reelProblem({ layout: "reel", seconds: null }), null);
});

test("a 16:9 video is refused for Instagram, and says to switch it to 9:16", () => {
  const p = reelProblem({ layout: "desktop", seconds: 60 });
  assert.match(p ?? "", /Make it 9:16/);
});

test("too short or too long is refused for Instagram only", () => {
  assert.match(reelProblem({ layout: "reel", seconds: 2 }) ?? "", /at least 3 s/);
  assert.match(reelProblem({ layout: "reel", seconds: 16 * 60 }) ?? "", /up to 15 min/);
  assert.equal(reelProblem({ layout: "reel", seconds: 15 * 60 }), null);
});
