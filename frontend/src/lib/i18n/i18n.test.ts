import assert from "node:assert/strict";
import { test } from "node:test";
import { en, es, hi, wordsFor } from "./index.ts";

test("E58 S58.7: every language has the same words; unknown ones are English", () => {
  for (const file of [es, hi]) assert.deepEqual(Object.keys(file), Object.keys(en));
  assert.equal(wordsFor("xx").create, "Create");
});
