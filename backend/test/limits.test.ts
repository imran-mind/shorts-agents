// Videos per user per day (E17).
import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyVideoLimit, jobVideoLimit, limitReached, videosToday } from "../src/lib/limits.ts";

test("daily video limit: default 3, from USER_DAILY_VIDEOS, 0 = none, none for the owner, bad values keep the default", () => {
  assert.equal(dailyVideoLimit({}, false), 3);
  assert.equal(dailyVideoLimit({ USER_DAILY_VIDEOS: "5" }, false), 5);
  assert.equal(dailyVideoLimit({ USER_DAILY_VIDEOS: "0" }, false), null);
  assert.equal(dailyVideoLimit({ USER_DAILY_VIDEOS: "5" }, true), null);
  for (const bad of ["-1", "2.5", "lots", " "]) assert.equal(dailyVideoLimit({ USER_DAILY_VIDEOS: bad }, false), 3, bad);
  assert.equal(jobVideoLimit({ SHORTS_DAILY_VIDEOS: "3" }), 3);
  assert.equal(jobVideoLimit({ SHORTS_DAILY_VIDEOS: "0" }), null);
  assert.equal(jobVideoLimit({}), null);
});

test("videos today: today's run ids only; the message says when it resets", () => {
  const ids = ["2026-12-05", "2026-12-05-2", "2026-12-06", "2026-12-06-2", "2026-12-06-10", "2026-12-066", "2026-12-06-x"];
  assert.equal(videosToday(ids, "2026-12-06"), 3);
  assert.equal(videosToday([], "2026-12-06"), 0);
  assert.equal(limitReached(2, 3), null);
  assert.equal(limitReached(5, null), null);
  assert.equal(limitReached(3, 3), "You've made 3 videos today (the limit is 3): it resets at midnight");
  assert.match(limitReached(1, 1) ?? "", /made 1 video today/);
});
