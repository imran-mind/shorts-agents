import assert from "node:assert/strict";
import { test } from "node:test";
import type { VideoLayoutOption } from "@contract";
import { aspectOf, layoutFor, otherLayout, ratioOf, relayoutEstimate, sizeOf } from "./layout.ts";

const OPTIONS: VideoLayoutOption[] = [
  { id: "reel", label: "Reel", ratio: "9:16", width: 1080, height: 1920, frame: "phone", platforms: ["YouTube Shorts"] },
  { id: "desktop", label: "Desktop", ratio: "16:9", width: 1920, height: 1080, frame: "monitor", platforms: ["YouTube"] },
];

test("layouts: the option for an id, the badge, the aspect ratio and the size", () => {
  assert.equal(layoutFor(OPTIONS, "desktop")?.label, "Desktop");
  assert.equal(layoutFor(OPTIONS, "square")?.id, "reel");
  assert.equal(layoutFor([], "reel"), undefined);
  assert.equal(ratioOf("reel"), "9:16");
  assert.equal(ratioOf("desktop"), "16:9");
  assert.equal(aspectOf(OPTIONS[1]!), "1920 / 1080");
  assert.equal(sizeOf(OPTIONS[0]!), "1080 × 1920");
});

test("S22.7: the other layout, and what switching costs", () => {
  assert.equal(otherLayout("reel"), "desktop");
  assert.equal(otherLayout("desktop"), "reel");
  assert.equal(relayoutEstimate(58), "about 3 min, no AI cost");
  assert.equal(relayoutEstimate(20), "about 2 min, no AI cost");
  assert.equal(relayoutEstimate(170), "about 7 min, no AI cost");
  assert.equal(relayoutEstimate(null), "about 3 min, no AI cost");
});
