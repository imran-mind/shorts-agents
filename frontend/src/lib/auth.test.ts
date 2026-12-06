import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanCode, cleanEmail, keysInDb, resendLabel, secondsLeft } from "./auth.ts";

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

test("keysInDb: with login on everyone's keys are their own (the owner's too); login off reads .env", () => {
  assert.equal(keysInDb({ enabled: false }), false);
  assert.equal(keysInDb({ enabled: true }), true);
});
