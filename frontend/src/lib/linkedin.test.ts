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
