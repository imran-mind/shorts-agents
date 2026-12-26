// S49.3 (#183): which pictures a post needs, drawn once per content.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { AppPost } from "../src/api/types.ts";
import { card, cardsOf, photoType, type DrawCard } from "../src/lib/cards.ts";

const post = (more: Partial<AppPost>) => ({ kind: "text", title: "T", platforms: ["instagram"], text: { instagram: "First line\nmore" }, ...more }) as AppPost;

test("cards: a photo post shows its title; a text post on Instagram its first line", () => {
  assert.equal(cardsOf(post({ kind: "image" }), "")[0]!.title, "T");
  assert.equal(cardsOf(post({}), "Amy")[0]!.title, "First line");
  assert.equal(cardsOf(post({ platforms: ["linkedin"] }), "").length, 0);
  assert.deepEqual(cardsOf(post({ kind: "video" }), "").map((c) => [c.variant, c.tall]), [[0, true], [1, true], [2, true]]);
});

test("cards: the same content is drawn once, also when asked twice at a time; a new title draws again", async () => {
  let drawn = 0;
  const draw: DrawCard = async (_p, out) => (drawn++, writeFileSync(out, "jpg"));
  const dir = mkdtempSync(join(tmpdir(), "cards-"));
  await Promise.all([card(dir, { title: "a" }, undefined, draw), card(dir, { title: "a" }, undefined, draw)]);
  await card(dir, { title: "a" }, undefined, draw);
  await card(dir, { title: "b" }, undefined, draw);
  assert.equal(drawn, 2);
  assert.deepEqual([photoType(Buffer.from([0xff, 0xd8, 0xff, 0])), photoType(Buffer.from("GIF89a"))], ["jpg", null]);
});
