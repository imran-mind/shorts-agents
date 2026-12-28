import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "@contract";
import { best, compared, periods, tip, totals } from "./results.ts";

const post = (day: string, ...d: [string, number?][]) => ({ day, deliveries: d.map(([platform, views]) => ({ platform, state: "posted", ...(views === undefined ? {} : { views }) })) }) as unknown as AppPost;

test("a post on two platforms counts once; a missing number is not 0", () => {
  const all = [post("2030-01-30", ["youtube", 10], ["instagram", 5]), post("2030-01-29", ["linkedin"])];
  assert.deepEqual(totals(all), { posts: 2, views: 15, likes: null, comments: null });
  assert.deepEqual([totals(all, "instagram").views, totals(all, "linkedin").views], [5, null]);
  assert.deepEqual(best(all).map((p) => p.day), ["2030-01-30"]);
});

test("periods and percent", () => {
  const all = ["2030-01-30", "2030-01-24", "2030-01-23", "2030-01-17", "2030-01-16"].map((d) => post(d, ["x", 1]));
  const week = periods(all, "7", "2030-01-30");
  assert.deepEqual([week.now.length, week.before!.length], [2, 2]);
  assert.equal(periods(all, "all", "2030-01-30").before, null);
  assert.deepEqual([compared(112, 100), compared(95, 100), compared(3, 3), compared(3, 0), compared(0, 0), compared(null, 1)], ["Up 12%", "Down 5%", "Same as before", "Up from 0", "Same as before", ""]);
});

test("the tip: clear winner, no winner, too few posts, winner is not a video", () => {
  const of = (kind: string, views: number) => ({ ...post("2030-01-30", ["x", views]), kind, title: "T" }) as AppPost;
  const win = tip([of("video", 21), of("text", 10), of("text", 1)], "7")!;
  assert.equal(win.text, "Your video T got more than twice the views of your next best post. Make one more video this week.");
  assert.deepEqual(win.pick, { mode: "video" });
  assert.equal(tip([of("video", 20), of("text", 10), of("text", 1)], "7"), null);
  assert.equal(tip([of("video", 100), of("text", 1)], "7"), null);
  assert.deepEqual(tip([of("image", 50), of("video", 10), of("text", 1)], "30")!.pick, { mode: "one", type: "image" });
});
