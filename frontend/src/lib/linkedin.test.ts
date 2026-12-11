import assert from "node:assert/strict";
import { test } from "node:test";
import { pdfProblem } from "./linkedin.ts";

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
