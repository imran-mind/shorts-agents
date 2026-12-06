import assert from "node:assert/strict";
import { test } from "node:test";
import { legalPageOf } from "./legal.ts";

test("legal pages: the hash picks privacy or terms; anything else is the app", () => {
  assert.equal(legalPageOf("#/privacy"), "privacy");
  assert.equal(legalPageOf("#/terms"), "terms");
  assert.equal(legalPageOf("#/terms?x=1"), "terms");
  for (const h of ["", "#/", "#/profile", "#/privacyx", "#privacy"]) assert.equal(legalPageOf(h), null, h);
});
