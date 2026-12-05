import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanCode, cleanEmail, isOwner, resendLabel, secondsLeft } from "./auth.ts";

test("cleanEmail: trims and lower-cases; anything that isn't an address is empty", () => {
  assert.equal(cleanEmail("  Me@Example.COM "), "me@example.com");
  for (const bad of ["", "me", "me@example", "a b@c.de", "<me@example.com>"]) assert.equal(cleanEmail(bad), "", bad);
});

test("cleanCode: digits only, at most 6 (a pasted '123 456' works)", () => {
  assert.equal(cleanCode("123 456"), "123456");
  assert.equal(cleanCode("12-34-56-78"), "123456");
  assert.equal(cleanCode("abc"), "");
});

test("resend countdown", () => {
  assert.equal(secondsLeft(0, 0), 60);
  assert.equal(secondsLeft(0, 18_500), 42);
  assert.equal(secondsLeft(0, 61_000), 0);
  assert.equal(resendLabel(42), "Resend in 42 s");
  assert.equal(resendLabel(0), "Resend code");
});

test("isOwner: login off is the owner; with login only the API's owner: true is", () => {
  assert.equal(isOwner({ enabled: false }), true);
  assert.equal(isOwner({ enabled: true, owner: true }), true);
  assert.equal(isOwner({ enabled: true, owner: false }), false);
  assert.equal(isOwner({ enabled: true }), false); // unknown: never show the app keys
});
