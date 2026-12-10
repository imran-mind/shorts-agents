import assert from "node:assert/strict";
import { test } from "node:test";
import type { VideoRow } from "@contract";
import { fileProblem, nameOf, recordings, sizeText, typeOf } from "./studio.ts";

const LIMITS = { maxMb: 200, types: ["video/mp4", "video/quicktime", "video/webm", "audio/mp4", "audio/mpeg", "audio/wav"] };

test("typeOf: the browser's type, else the extension", () => {
  assert.equal(typeOf("a.mp4", "video/mp4", LIMITS.types), "video/mp4");
  assert.equal(typeOf("talk.MOV", "", LIMITS.types), "video/quicktime");
  assert.equal(typeOf("clip.m4a", "audio/x-m4a-odd", LIMITS.types), "audio/mp4");
  assert.equal(typeOf("notes.pdf", "application/pdf", LIMITS.types), null);
});

test("fileProblem: type, empty and size, with what to do", () => {
  assert.equal(fileProblem({ name: "a.mp4", type: "video/mp4", size: 5e6 }, LIMITS), null);
  assert.match(fileProblem({ name: "a.pdf", type: "application/pdf", size: 5 }, LIMITS) ?? "", /MP4, MOV or WebM/);
  assert.match(fileProblem({ name: "a.mp4", type: "video/mp4", size: 0 }, LIMITS) ?? "", /empty/);
  assert.match(fileProblem({ name: "a.mp4", type: "video/mp4", size: 250e6 }, LIMITS) ?? "", /250\.0 MB; the limit is 200 MB/);
});

test("sizeText and nameOf", () => {
  assert.deepEqual([sizeText(1_500), sizeText(12_300_000), sizeText(1_200_000_000)], ["2 KB", "12.3 MB", "1.2 GB"]);
  assert.equal(nameOf("My podcast clip.mp4"), "My podcast clip");
  assert.equal(nameOf(".mp4"), "My recording");
});

test("recordings: only Recording Studio videos", () => {
  const row = (runId: string, source?: "recording") => ({ runId, ...(source ? { source } : {}) }) as VideoRow;
  assert.deepEqual(recordings([row("a", "recording"), row("b"), row("c", "recording")]).map((r) => r.runId), ["a", "c"]);
});
