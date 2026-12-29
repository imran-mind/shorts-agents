import assert from "node:assert/strict";
import { test } from "node:test";
import { keptSeen, noticeKey } from "./notices.ts";

test("S25.4: a closed notice stays closed while it stands, and is forgotten once gone", () => {
  const n = { id: "p1", setId: "s1", title: "T", ready: false };
  assert.deepEqual(keptSeen([noticeKey(n)], [n]), ["p1:stopped"]);
  assert.deepEqual(keptSeen([noticeKey(n)], [{ ...n, ready: true }]), []);
});
