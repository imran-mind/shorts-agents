// The draft card's Instagram state (#129): published links, failed reasons with Retry, and no internal ids.
import { test } from "node:test";
import assert from "node:assert/strict";
import { instagramView } from "../src/api/drafts.ts";

test("no Instagram publish → no badge", () => {
  assert.equal(instagramView(undefined), null);
});

test("a published video shows its post; media ids and containers are not sent", () => {
  const v = instagramView({ status: "published", permalink: "https://www.instagram.com/reel/abc/", mediaId: "m1", containerId: "c1", attempts: 1 } as never);
  assert.deepEqual(v, { status: "published", permalink: "https://www.instagram.com/reel/abc/", error: null, retryable: false });
  assert.ok(!JSON.stringify(v).includes("m1"));
});

test("a failed publish keeps its reason and whether Retry can help", () => {
  const v = instagramView({ status: "failed", error: "Instagram's daily limit (100 posts) is reached", retryable: true });
  assert.equal(v?.status, "failed");
  assert.equal(v?.retryable, true);
  assert.equal(v?.permalink, null);
});
