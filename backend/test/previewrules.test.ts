// S51.2 (#195): the screen counts for X exactly as the server does.
import assert from "node:assert/strict";
import { test } from "node:test";
import { xLength } from "../src/lib/platformrules.ts";
import { pagesOn, xLength as onScreen } from "../../frontend/src/lib/preview.ts";

test("preview: same X count on the screen and the server; X shows four pages", () => {
  for (const s of ["", "plain words", "emoji 👨‍👩‍👧 ok", "see https://example.com/a/very/long/path now", "慢慢练习", "تعلّم"]) assert.equal(onScreen(s), xLength(s), s);
  assert.deepEqual(pagesOn("x", 5), [0, 1, 3, 4]);
  assert.deepEqual(pagesOn("linkedin", 5), [0, 1, 2, 3, 4]);
});
