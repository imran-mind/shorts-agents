import assert from "node:assert/strict";
import { test } from "node:test";
import type { TemplateCategory, VideoTemplate } from "@contract";
import { categoryText, countLine, fitWarnings, galleryOf, ratios, searchCategories, templateName } from "./templates.ts";

const cat = (id: string, label: string, hi: string): TemplateCategory => ({ id, icon: "•", label, hi, description: `${label} videos`, own: 1 });
const tpl = (id: string, extra: Partial<VideoTemplate> = {}): VideoTemplate => ({
  id, version: 1, name: id, description: "", universal: false, categories: [], renders: true, tags: [], badges: [],
  layouts: ["reel", "desktop"], languages: ["english", "hinglish"], style: "neon", controls: [], ...extra,
});
const cats = [cat("horror", "Horror & Mystery", "हॉरर और रहस्य"), cat("finance", "Finance & Investing", "वित्त और निवेश")];

test("categories: searchable in English and Hindi; the chosen one stays (E23)", () => {
  assert.deepEqual(searchCategories(cats, "myst").map((c) => c.id), ["horror"]);
  assert.deepEqual(searchCategories(cats, "निवेश").map((c) => c.id), ["finance"]);
  assert.deepEqual(searchCategories(cats, "zzz", "finance").map((c) => c.id), ["finance"]);
  assert.equal(searchCategories(cats, " ").length, 2);
  assert.equal(categoryText(cats[0]!), "• Horror & Mystery · हॉरर और रहस्य");
});

test("gallery: the category's own templates, then the universal ones; the count line", () => {
  const list = { templates: [tpl("u1", { universal: true }), tpl("h1", { categories: ["horror"] }), tpl("f1", { categories: ["finance"] })] };
  assert.deepEqual(galleryOf(list, "horror").map((t) => t.id), ["h1", "u1"]);
  assert.deepEqual(galleryOf(list, null).map((t) => t.id), ["u1"]);
  assert.equal(countLine(8, cats[0]), "8 styles for Horror & Mystery");
  assert.equal(countLine(1, undefined), "1 style for every channel");
});

test("warnings for a layout or language the template wasn't made for; names and ratios", () => {
  assert.deepEqual(fitWarnings(tpl("x", { layouts: ["reel"], languages: ["english"] }), "desktop", "hinglish"), ["Made for 9:16", "Not tuned for Hinglish"]);
  assert.deepEqual(fitWarnings(tpl("x"), "reel", "english"), []);
  const list = { templates: [tpl("a", { name: "Alpha" }), tpl("b", { name: "Beta" })], defaultTemplate: "b" };
  assert.deepEqual([templateName(list, "a"), templateName(list, null)], ["Alpha", "Beta"]);
  assert.deepEqual(ratios(tpl("x")), ["9:16", "16:9"]);
});
