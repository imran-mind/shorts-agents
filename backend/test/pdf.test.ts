// S49.5 (#185): the hand-written PDF's table points at its objects, and the pages are the pictures.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pdfFromJpegs } from "../src/lib/pdf.ts";

test("pdf: one page per picture, offsets right", () => {
  const pdf = pdfFromJpegs([Buffer.from([0xff, 0xd8, 1]), Buffer.from([0xff, 0xd8, 2])], 1080, 1350);
  const s = pdf.toString("latin1");
  assert.match(s, /^%PDF-1\.4/);
  assert.match(s, /\/Count 2 /);
  const table = Number(/startxref\n(\d+)/.exec(s)![1]);
  assert.ok(s.slice(table).startsWith("xref"));
  [...s.slice(table).matchAll(/^(\d{10}) 00000 n $/gm)].forEach((m, i) => assert.ok(s.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)));
});
