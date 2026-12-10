// E24 (issue #25): the daily video quota's rules: midnight IST, what counts, refunds, limits and the `quota` CLI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dayIn, effectiveLimit, globalDefault, jobVideoLimit, limitFor, quotaExceeded, quotaOf, refunded, resetsAt, startOf, usedToday, videos } from "../src/lib/quota.ts";
import { createStore } from "../src/lib/store.ts";
import { createUsers, memoryDirectory } from "../src/lib/users.ts";
import { quotaCommand } from "../src/quotacmd.ts";

const IST = "Asia/Kolkata";

test("the day ends at midnight IST, whatever the server's clock", () => {
  // 18:29 UTC = 23:59 IST; 18:30 UTC = 00:00 IST the next day.
  assert.equal(dayIn(IST, new Date("2026-12-09T18:29:00Z")), "2026-12-09");
  assert.equal(dayIn(IST, new Date("2026-12-09T18:30:00Z")), "2026-12-10");
  assert.equal(resetsAt(IST, new Date("2026-12-09T10:00:00Z")), "2026-12-09T18:30:00.000Z");
  assert.equal(resetsAt(IST, new Date("2026-12-09T18:30:00Z")), "2026-12-10T18:30:00.000Z");
  assert.equal(resetsAt("UTC", new Date("2026-12-09T10:00:00Z")), "2026-12-10T00:00:00.000Z");
});

test("what counts: runs started today (IST); failed-before-video and cancelled ones are refunded; a reset forgets the rest", () => {
  const now = new Date("2026-12-10T06:00:00Z"); // 11:30 IST
  const runs = [
    { date: "2026-12-10", startedAt: "2026-12-10T03:00:00Z", done: ["video"] }, // counts
    { date: "2026-12-09-2", startedAt: "2026-12-09T19:00:00Z", done: [] }, // 00:30 IST today: counts (still running)
    { date: "2026-12-09", startedAt: "2026-12-09T18:00:00Z", done: ["video"] }, // 23:30 IST yesterday
    { date: "2026-12-10-2", startedAt: "2026-12-10T04:00:00Z", failed: "script", current: null }, // refunded
    { date: "2026-12-10-3", startedAt: "2026-12-10T04:30:00Z", failed: "framecheck", done: ["video"] }, // made its video: counts
    { date: "2026-12-10-4", startedAt: "2026-12-10T05:00:00Z", cancelled: true }, // refunded
  ];
  assert.equal(usedToday(runs, { tz: IST, now }), 3);
  assert.equal(usedToday(runs, { tz: IST, now, refundFailed: false }), 4);
  assert.equal(usedToday(runs, { tz: IST, now, resetAt: "2026-12-10T03:30:00Z" }), 1);
  assert.equal(refunded({ date: "x", failed: "video", current: "video" }), false); // being retried right now
  // Older runs without startedAt: their first timed step, else their id's day.
  assert.equal(startOf({ date: "2026-12-10", timing: { video: { started: "2026-12-10T05:00:00Z" }, research: { started: "2026-12-10T04:00:00Z" } } }).toISOString(), "2026-12-10T04:00:00.000Z");
  assert.equal(dayIn(IST, startOf({ date: "2026-12-10" })), "2026-12-10");
});

test("limits: the owner and unlimited users have none; a user's own beats the default; the default from settings, env, or 1", () => {
  assert.equal(effectiveLimit({ unlimited: true, override: 5, defaultDaily: 1 }), null);
  assert.equal(effectiveLimit({ unlimited: false, override: 3, defaultDaily: 1 }), 3);
  assert.equal(effectiveLimit({ unlimited: false, override: 0, defaultDaily: 1 }), 0);
  assert.equal(effectiveLimit({ unlimited: false, override: null, defaultDaily: 2 }), 2);
  assert.equal(globalDefault(null, {}), 1);
  assert.equal(globalDefault(null, { USER_DAILY_VIDEOS: "4" }), 4);
  assert.equal(globalDefault(null, { USER_DAILY_VIDEOS: "0" }), null);
  assert.equal(globalDefault(null, { USER_DAILY_VIDEOS: "lots" }), 1);
  assert.equal(globalDefault(2, { USER_DAILY_VIDEOS: "4" }), 2); // the saved one wins
  assert.equal(limitFor(true, { daily: 2, unlimited: false }, { defaultDaily: 1 }, {}), null);
  assert.equal(limitFor(false, { daily: null, unlimited: false }, { defaultDaily: null }, {}), 1);
  assert.deepEqual([jobVideoLimit({ SHORTS_DAILY_VIDEOS: "3" }), jobVideoLimit({ SHORTS_DAILY_VIDEOS: "0" }), jobVideoLimit({ SHORTS_DAILY_VIDEOS: "none" }), jobVideoLimit({})], [3, 0, null, null]);
});

test("the refusal: 429 body with code, numbers, reset time; singular and plural", () => {
  const now = new Date("2026-12-10T06:00:00Z");
  assert.equal(quotaExceeded(quotaOf(0, 1, IST, now)), null);
  assert.equal(quotaExceeded(quotaOf(9, null, IST, now)), null);
  const one = quotaExceeded(quotaOf(1, 1, IST, now))!;
  assert.deepEqual([one.code, one.limit, one.used, one.resetsAt], ["DAILY_QUOTA_EXCEEDED", 1, 1, "2026-12-10T18:30:00.000Z"]);
  assert.match(one.error, /you can create 1 video per day/);
  assert.match(quotaExceeded(quotaOf(3, 3, IST, now))!.error, /3 videos per day/);
  assert.deepEqual([videos(1), videos(0), videos(2)], ["1 video", "0 videos", "2 videos"]);
  assert.deepEqual(quotaOf(1, 3, IST, now).remaining, 2);
});

test("quota CLI: list, set, reset and default, each audited; refused without several users", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-quota-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  copyFileSync(join(import.meta.dirname, "..", "config.json"), join(root, "config.json"));
  const owner = createStore(root);
  const dir = memoryDirectory("owner", "boss@example.com");
  const users = createUsers({ root, dir, ownerId: "owner", ownerStore: owner, env: {} });
  const amy = await users.forEmail("amy@example.com");
  const now = new Date("2026-12-10T06:00:00Z");
  await assert.rejects(quotaCommand(["list"], null, owner, {}), /needs MongoDB and login/);
  assert.match(await quotaCommand(["set", "--email", "AMY@example.com", "--limit", "3"], users, owner, {}, now), /amy@example.com: 3 a day/);
  assert.equal((await users.forId(amy.userId)).store.cfg().quota.daily, 3);
  assert.match(await quotaCommand(["set", "--email", "amy@example.com", "--limit", "unlimited"], users, owner, {}, now), /unlimited/);
  assert.match(await quotaCommand(["reset", "--email", "amy@example.com"], users, owner, {}, now), /reset/);
  assert.match(await quotaCommand(["default", "2"], users, owner, {}, now), /2 videos a day by default/);
  const list = await quotaCommand(["list"], users, owner, {}, now);
  assert.match(list, /boss@example.com \(owner\): 0 today · unlimited/);
  assert.match(list, /amy@example.com: 0 today · unlimited \(own\)/);
  assert.deepEqual(owner.cfg().quota.audit.map((a) => [a.by, a.user, a.field]), [
    ["cli", "amy@example.com", "daily"],
    ["cli", "amy@example.com", "unlimited"],
    ["cli", "amy@example.com", "reset"],
    ["cli", "everyone", "defaultDaily"],
  ]);
  await assert.rejects(quotaCommand(["set", "--email", "nobody@example.com", "--limit", "2"], users, owner, {}), /No user with the email/);
  await assert.rejects(quotaCommand(["set", "--email", "amy@example.com", "--limit", "-2"], users, owner, {}), /Usage/);
});
