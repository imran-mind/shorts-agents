import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "@contract";
import { approvedCount, openDraft } from "./checklist.ts";

const p = (id: string, detail: AppPost["detail"]) => ({ id, detail }) as AppPost;

test("check list: counts approved and opens the first that needs a check", () => {
  const posts = [p("a", "approved"), p("b", "making"), p("c", "check")];
  assert.equal(approvedCount(posts), "1 of 3 approved");
  assert.equal(openDraft(posts, null)!.id, "c");
  assert.equal(openDraft(posts, "b")!.id, "b");
});
