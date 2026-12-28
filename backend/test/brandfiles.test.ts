import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { addBrandItem, logoOf, removeBrandItem } from "../src/lib/brandfiles.ts";

test("E58 S58.3: one logo, and remove deletes the file", () => {
  const dir = mkdtempSync(join(tmpdir(), "brand-"));
  const [first] = addBrandItem(dir, "logo", "a.png", { file: Buffer.from("a"), type: "png" });
  const items = addBrandItem(dir, "logo", "b.png", { file: Buffer.from("b"), type: "png" });
  assert.equal(items.length, 1);
  assert.equal(existsSync(join(dir, first!.file!)), false);
  assert.equal(logoOf(dir), items[0]!.file);
  assert.deepEqual(removeBrandItem(dir, items[0]!.id), []);
  assert.equal(existsSync(join(dir, items[0]!.file!)), false);
});
