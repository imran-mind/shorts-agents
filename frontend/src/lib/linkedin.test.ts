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
