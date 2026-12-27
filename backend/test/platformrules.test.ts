// S45.6 (#160): every kind with every platform, X's counting and the conversions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fitPages, KIND_RULES, ruleProblem, wrongPlatform, xLength } from "../src/lib/platformrules.ts";
import type { PostKind, PostPlatform } from "../src/api/types.ts";

test("every kind with every platform: only videos go to YouTube", () => {
  for (const kind of Object.keys(KIND_RULES) as PostKind[])
    for (const p of ["youtube", "instagram", "linkedin", "x"] as PostPlatform[])
      assert.equal(wrongPlatform({ kind, platforms: [p] }) === null, p !== "youtube" || kind === "video" || kind === "short", `${kind} ${p}`);
});

test("X counts: 280 passes, 281 doesn't; emoji and CJK count 2, a link 23", () => {
  const post = (x: string) => ({ kind: "text" as const, platforms: ["x" as const], title: "", text: { x }, media: [] });
  assert.equal(ruleProblem(post("a".repeat(280))), null);
  assert.match(ruleProblem(post("a".repeat(281)))!, /280/);
  assert.equal(xLength("👨‍👩‍👧"), 2);
  assert.equal(xLength("🇮🇳 1"), 4);
  assert.equal(xLength("中文"), 4);
  assert.equal(xLength("see https://example.com/a/very/long/path/that/goes/on"), 27);
});

test("title line counts for X; pictures and pages", () => {
  assert.match(ruleProblem({ kind: "text", platforms: ["x"], title: "t".repeat(10), text: { x: "a".repeat(270) }, media: [] })!, /280/);
  assert.match(ruleProblem({ kind: "carousel", platforms: ["linkedin"], title: "", text: {}, media: ["1"] })!, /2 to 20/);
  assert.equal(ruleProblem({ kind: "pdf", platforms: ["instagram"], title: "", text: {}, media: [] }), null);
  assert.match(ruleProblem({ kind: "video", platforms: ["youtube"], title: "", text: {}, media: [] })!, /not ready/);
  assert.deepEqual(fitPages([1, 2, 3, 4, 5], 4), [1, 2, 4, 5]);
  assert.deepEqual(fitPages([1, 2], 4), [1, 2]);
});
