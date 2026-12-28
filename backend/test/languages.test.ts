import assert from "node:assert/strict";
import { test } from "node:test";
import { hasNoSpaces, isRtl } from "../src/lib/editing.ts";

test("E61 S61.1: captions know right-to-left words and scripts without spaces", () => {
  assert.equal(isRtl("مرحبا بالعالم"), true);
  assert.equal(isRtl("Hello, नमस्ते"), false);
  for (const s of ["今天我们学习", "きょうは", "วันนี้"]) assert.equal(hasNoSpaces(s), true, s);
  for (const s of ["Hello", "안녕하세요 여러분", "مرحبا"]) assert.equal(hasNoSpaces(s), false, s);
});
