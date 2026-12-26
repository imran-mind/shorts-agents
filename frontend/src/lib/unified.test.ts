import assert from "node:assert/strict";
import { test } from "node:test";
import { dashboardPageOf, dashboardPath } from "./paths.ts";
import { isUnifiedOnly, postsBadge, UNIFIED_NAV, unifiedPage } from "./unified.ts";

test("unified: every new page's path reads back as that page", () => {
  for (const id of UNIFIED_NAV) assert.equal(dashboardPageOf(dashboardPath(id)), id);
});

test("unified: /dashboard is Create; only the new pages are new-only", () => {
  assert.equal(unifiedPage("home"), "create");
  assert.equal(unifiedPage("drafts"), "drafts");
  assert.equal(isUnifiedOnly("posts"), true);
  assert.equal(isUnifiedOnly("create"), false);
  assert.equal(isUnifiedOnly("drafts"), false);
});

test("unified: the Posts count for none, waiting and failed", () => {
  assert.equal(postsBadge(0, 0), null);
  assert.deepEqual(postsBadge(3, 0), { count: 3, tone: "waiting", label: "Waiting for you" });
  assert.deepEqual(postsBadge(3, 2), { count: 5, tone: "failed", label: "2 posts failed" });
  assert.deepEqual(postsBadge(0, 1), { count: 1, tone: "failed", label: "1 post failed" });
});
