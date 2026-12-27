import assert from "node:assert/strict";
import { test } from "node:test";
import { actionFor, beforePublish, ShortProblem } from "../src/lib/postfail.ts";

test("every reason has one action", () => {
  const want: [string, string][] = [
    ["LinkedIn signed you out, so we could not post it.", "connect"],
    ["X signed you out, so we could not post it.", "connect"],
    ["YouTube did not accept the sign-in: press Connect YouTube again", "connect"],
    ["Instagram is not connected", "connect"],
    ["This is over X's 280 characters. Make it shorter.", "edit"],
    ["X takes 4 pictures and this post has 6. Nothing was cut.", "edit"],
    ["X takes no PDF. Post it as pictures.", "edit"],
    ["X refused it: you already posted these words.", "edit"],
    ["This post has no picture for Instagram", "edit"],
    ["The video file is gone. Make it again.", "edit"],
    ["We are not sure it went out. Check X before trying again.", "check"],
    ["This month's limit for X is used up. It can go out next month.", "retry"],
    ["We missed its time. Choose a new time.", "retry"],
    ["LinkedIn has had too many requests. Try again later.", "retry"],
  ];
  for (const [reason, action] of want) assert.equal(actionFor(reason), action, reason);
});

test("only passing problems are short", async () => {
  await assert.rejects(beforePublish(async () => Promise.reject(new TypeError("fetch failed"))), ShortProblem);
  await assert.rejects(beforePublish(async () => Promise.reject(Object.assign(new Error("busy"), { code: "RETRY" }))), ShortProblem);
  await assert.rejects(beforePublish(async () => Promise.reject(new Error("refused"))), (e) => !(e instanceof ShortProblem));
});
