import assert from "node:assert/strict";
import { test } from "node:test";
import { usesLine } from "./uses.ts";

const u = (v: number, p: number) => ({ videos: { used: v, limit: 10 }, posts: { used: p, limit: 30 }, renews: "2027-01-01" });

test("the use line", () => {
  assert.equal(usesLine(u(4, 8), "week", true).line, "Uses 1 video and 4 posts. After this you have 5 videos and 18 posts left this month.");
  assert.equal(usesLine(u(0, 0), "week", false).line, "Uses nothing yet.");
  const none = usesLine(u(10, 0), "week", true);
  assert.equal(none.line, "Uses 4 posts. After this you have 0 videos and 26 posts left this month.");
  assert.match(none.noVideos!, /used all 10 videos.*start on 1 January/);
  assert.equal(usesLine(u(10, 0), "video", true).blocked, true);
});
