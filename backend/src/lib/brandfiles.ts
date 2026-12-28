// E58 S58.3 (#243): what the user added about themselves. A logo and photos are kept as files; the LinkedIn PDF and the
// website are read once, and only their name is kept. Remove deletes the file.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrandItem } from "../api/types.ts";

export const PHOTOS_MAX = 20;
const list = (dir: string) => join(dir, "brand.json");

export function brandItems(dir: string): BrandItem[] {
  return existsSync(list(dir)) ? (JSON.parse(readFileSync(list(dir), "utf8")) as BrandItem[]) : [];
}

function keep(dir: string, items: BrandItem[]): BrandItem[] {
  mkdirSync(dir, { recursive: true });
  writeFileSync(list(dir), JSON.stringify(items));
  return items;
}

/** One logo, one PDF, one website; many photos. */
export function addBrandItem(dir: string, kind: BrandItem["kind"], name: string, image?: { file: Buffer; type: "jpg" | "png" }): BrandItem[] {
  mkdirSync(dir, { recursive: true });
  const file = image && `brand-${createHash("sha256").update(image.file).digest("hex").slice(0, 24)}.${image.type}`;
  if (image) writeFileSync(join(dir, file!), image.file);
  const before = brandItems(dir);
  const gone = before.filter((i) => (kind === "photo" ? i.file === file && i.kind === "photo" : i.kind === kind));
  const rest = before.filter((i) => !gone.includes(i));
  for (const i of gone) drop(dir, i, [...rest, { file } as BrandItem]);
  return keep(dir, [...rest, { id: randomBytes(6).toString("hex"), kind, name: name.slice(0, 200), ...(file ? { file } : {}) }]);
}

const drop = (dir: string, item: BrandItem, still: BrandItem[]) => {
  if (item.file && !still.some((i) => i.file === item.file)) rmSync(join(dir, item.file), { force: true });
};

export function removeBrandItem(dir: string, id: string): BrandItem[] {
  const all = brandItems(dir);
  const item = all.find((i) => i.id === id);
  const rest = all.filter((i) => i.id !== id);
  if (item) drop(dir, item, rest);
  return keep(dir, rest);
}

export const logoOf = (dir: string): string | undefined => brandItems(dir).find((i) => i.kind === "logo")?.file;
