import assert from "node:assert/strict";
import { test } from "node:test";
import type { DailyQuota } from "@contract";
import { limitText, parseLimit, quotaBanner, quotaFull, quotaLine } from "./quota.ts";

const q = (used: number, limit: number | null): DailyQuota => ({ used, limit, remaining: limit === null ? null : Math.max(0, limit - used), resetsAt: "2026-12-10T18:30:00.000Z", unlimited: limit === null });

test("quota words: full or not, the line by Create, singular and plural, Hindi too (E24)", () => {
  assert.deepEqual([quotaFull(q(1, 1)), quotaFull(q(0, 1)), quotaFull(q(9, null))], [true, false, false]);
  assert.equal(quotaLine(q(0, 1)), "1 of 1 videos left today");
  assert.equal(quotaLine(q(1, 3)), "2 of 3 videos left today");
  assert.equal(quotaLine(q(5, null)), "Unlimited videos today");
  assert.match(quotaBanner(1).en, /create 1 video per day\. Your quota resets at 12:00 AM IST\. Need more\? Contact the admin\./);
  assert.match(quotaBanner(3).en, /3 videos per day/);
  assert.match(quotaBanner(3).hi, /हर दिन 3 वीडियो/);
  assert.deepEqual([limitText(null), limitText(2)], ["Unlimited", "2 a day"]);
  assert.deepEqual([parseLimit(""), parseLimit(" 3 "), parseLimit("-1"), parseLimit("x"), parseLimit("1001")], ["default", 3, null, null, null]);
});
