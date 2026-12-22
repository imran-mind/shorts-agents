import assert from "node:assert/strict";
import { test } from "node:test";
import { firstLines, foldAt, imageDownloadName, imageUrl, inTab, nextFreeDay, pdfProblem, photoProblem, tabCounts, versionName, wantsImage } from "./linkedin.ts";

test("linkedin: the profile PDF is checked before it uploads (S36.1)", () => {
  assert.equal(pdfProblem({ name: "Profile.pdf", type: "application/pdf", size: 120_000 }), null);
  assert.equal(pdfProblem({ name: "Profile.PDF", type: "", size: 120_000 }), null);
  assert.match(pdfProblem({ name: "me.docx", type: "application/msword", size: 1000 })!, /PDF LinkedIn made/);
  assert.match(pdfProblem({ name: "Profile.pdf", type: "application/pdf", size: 0 })!, /empty/);
  assert.match(pdfProblem({ name: "Profile.pdf", type: "application/pdf", size: 6 * 1024 * 1024 })!, /5 MB/);
});

test("linkedin: expertise chips are added once, trimmed (S36.2)", async () => {
  const { addChip } = await import("./linkedin.ts");
  assert.deepEqual(addChip(["Go"], " Rust "), ["Go", "Rust"]);
  assert.deepEqual(addChip(["Go"], "go"), ["Go"]);
  assert.deepEqual(addChip(["Go"], "   "), ["Go"]);
});

test("linkedin: the rhythm line (S36.4)", async () => {
  const { rhythmLine } = await import("./linkedin.ts");
  assert.equal(rhythmLine(1), "1 post a week. 3 to 5 is a good start.");
  assert.equal(rhythmLine(3), "3 posts a week. 3 to 5 is a good start.");
  assert.match(rhythmLine(7), /That's a lot/);
});

test("linkedin calendar: Monday-first month weeks, weekdays, months on and day labels (S36.5)", async () => {
  const { addMonths, dayLabel, monthWeeks, weekdayOf } = await import("./linkedin.ts");
  const w = monthWeeks("2026-12-11");
  assert.equal(w.length, 5);
  assert.deepEqual([w[0]![0], w.at(-1)!.at(-1)], ["2026-11-30", "2027-01-03"]);
  assert.equal(monthWeeks("2027-02-10").length, 4); // Feb 2027 starts on a Monday
  assert.deepEqual([weekdayOf("2026-12-14"), weekdayOf("2026-12-13")], [0, 6]);
  assert.deepEqual([addMonths("2026-12-31", 1), addMonths("2026-01-15", -1)], ["2027-01-01", "2025-12-01"]);
  assert.equal(dayLabel("2026-12-14"), "Mon 14 Dec");
});

test("S36.7: drafts tabs, counts, first lines and the next free posting day", () => {
  const v = (text: string) => [{ text }];
  const posts = [
    { day: "2026-12-16", status: "review" as const, versions: v("Hook line\n\nSecond line\nThird"), current: 0, about: "B" },
    { day: "2026-12-14", status: "review" as const, versions: v("Earlier"), current: 0, about: "A" },
    { day: "2026-12-10", status: "posted" as const, versions: v("Old"), current: 0, about: "C" },
    { day: "2026-12-12", status: "posted" as const, versions: v("Newer"), current: 0, about: "D" },
    { day: "2026-12-18", status: "idea" as const, versions: [], current: 0, about: "Just an idea" },
  ];
  assert.deepEqual(inTab(posts, "review").map((p) => p.about), ["A", "B"]);
  assert.deepEqual(inTab(posts, "posted").map((p) => p.about), ["D", "C"]);
  assert.deepEqual(tabCounts(posts), { review: 2, approved: 0, posted: 2, all: 5 });
  assert.equal(firstLines(posts[0]!), "Hook line Second line");
  assert.equal(firstLines(posts[4]!), "Just an idea");
  assert.equal(firstLines({ ...posts[1]!, versions: v("x".repeat(300)) }).length, 160);
  // Mon 14 Dec is taken; Wed 16 too; Fri 18 has an idea: the next free Mon/Wed/Fri is Mon 21.
  assert.equal(nextFreeDay("2026-12-14", [0, 2, 4], posts), "2026-12-21");
  assert.equal(nextFreeDay("2026-12-15", [], posts), "2026-12-15");
});

test("S36.8: the preview folds like LinkedIn; versions are named", () => {
  assert.deepEqual(foldAt("One\nTwo"), { head: "One\nTwo", more: false });
  assert.deepEqual(foldAt("One\nTwo\nThree\nFour"), { head: "One\nTwo\nThree", more: true });
  const long = foldAt(`${"word ".repeat(60)}end`);
  assert.ok(long.more && long.head.length <= 210 && !long.head.endsWith(" "));
  assert.equal(versionName({ n: 2, by: "thoughts" }), "v2 · With your thoughts");
  assert.equal(versionName({ n: 3, by: "edit" }), "v3 · Your edit");
});

test("linkedin: the post's picture: which types, its address, the photo check, the download name (S36.11)", () => {
  assert.deepEqual(["image", "image-only", "multi-image", "text", "carousel"].map(wantsImage), [true, true, true, false, false]);
  assert.equal(imageUrl("ab12", 3, "ab12-v3-x.png"), "/api/linkedin/posts/image?id=ab12&n=3&f=ab12-v3-x.png");
  assert.equal(photoProblem({ type: "image/jpeg", size: 2e6 }), null);
  assert.match(photoProblem({ type: "image/gif", size: 10 })!, /PNG, JPEG or WebP/);
  assert.match(photoProblem({ type: "image/png", size: 0 })!, /empty/);
  assert.match(photoProblem({ type: "image/png", size: 9 * 1024 * 1024 })!, /8 MB/);
  assert.equal(imageDownloadName("2026-12-14", "ab-v1-x.jpg"), "linkedin-2026-12-14.jpg");
});

test("E44: the list's page and filter live in the address; defaults are left out (issues #147, #149)", async () => {
  const { listParams, listQuery } = await import("./linkedin.ts");
  assert.deepEqual(listParams(new URLSearchParams("page=3&status=failed")), { page: 3, status: "failed" });
  assert.deepEqual(listParams(new URLSearchParams("page=-2&status=nope")), { page: 1, status: "all" });
  assert.deepEqual(listParams(new URLSearchParams("page=1.5")), { page: 1, status: "all" });
  assert.deepEqual(listQuery({ page: 1, status: "all" }), {});
  assert.deepEqual(listQuery({ page: 2, status: "review" }), { page: "2", status: "review" });
});

test("E44: a card's title, hashtags, costs, models and history (issues #146, #148)", async () => {
  const { postTitle, hashtags, costText, costSummary, modelsUsed, historyOf, STATUS, STATUS_SIGN, typeName } = await import("./linkedin.ts");
  const p = { about: "", versions: [{ text: "\n  First line here\nSecond" }], current: 0, status: "review" };
  assert.equal(postTitle(p), "First line here");
  assert.equal(postTitle({ ...p, about: "One VM" }), "One VM");
  assert.equal(postTitle({ ...p, versions: [], status: "drafting" }), "A new post from your content pillars");
  assert.equal(postTitle({ ...p, about: "x".repeat(100) }).length, 90);
  assert.deepEqual(hashtags("We shipped #AI and #Cloud. Again #ai! Not a#tag, not &#39; nor #a"), ["#AI", "#Cloud"]);
  assert.deepEqual(hashtags("#DevOps\n#हिंदी"), ["#DevOps", "#हिंदी"]);
  assert.deepEqual([costText(0), costText(0.0123), costText(0.25)], ["$0.00", "$0.0123", "$0.25"]);
  const costs = [{ step: "text" as const, what: "Draft", usd: 0.01, model: "claude-haiku" }, { step: "image" as const, what: "Picture", usd: 0.039, model: "gemini-img" }, { step: "text" as const, what: "Rewrite", usd: 0.005, model: "claude-haiku" }];
  assert.deepEqual(costSummary({ costUsd: 0.054, costs }), { text: 0.015, image: 0.039, total: 0.054, known: true });
  assert.equal(costSummary({ costUsd: 0.02 }).known, false); // before the breakdown
  assert.deepEqual(modelsUsed({ costUsd: 0, costs }), ["claude-haiku", "gemini-img"]);
  const at = "2026-12-14T10:00:00Z";
  assert.deepEqual(historyOf({ status: "posted", createdAt: at, approvedAt: at, postedAt: at }).map((h) => h.status), ["idea", "review", "approved", "posted"]);
  assert.deepEqual(historyOf({ status: "failed", createdAt: at, approvedAt: null, postedAt: null, history: [{ status: "idea", at }, { status: "failed", at }] }).map((h) => h.status), ["idea", "failed"]);
  for (const k of Object.keys(STATUS) as (keyof typeof STATUS)[]) assert.ok(STATUS_SIGN[k]); // never colour alone
  assert.deepEqual([typeName("image"), typeName("image-only"), typeName("auto")], ["Image + text", "Image only", "AI picks"]);
});
