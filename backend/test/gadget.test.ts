// E38 (issue #89): the 3D Gadget Showcase's pure helpers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanSpecs, countUpOf, cueFor, featuredProblem, gadgetInputSchema, gadgetRules, showcasePlan, specLines, speakUnits, type FeaturedSpec } from "../src/lib/gadget.ts";
import { checkPlan, cueInLine } from "../src/lib/scenePlan.ts";
import { scenePlanSchema } from "../src/lib/scenes.ts";

const spec = (name: string, value: string, area: FeaturedSpec["area"] = "other"): FeaturedSpec => ({ name, value, area, source: "" });
const featured = [spec("Main camera", "200 MP", "camera"), spec("Battery", "5000 mAh", "battery"), spec("Refresh rate", "120 Hz", "display"), spec("Weight", "187 g", "body")];
const lines = [
  "This is the lightest flagship of 2026, and here's why it matters.",
  "The main camera is 200MP.",
  "That means crisp zoom shots, even at night.",
  "The battery is 5000mAh.",
  "A full day of heavy use, easily.",
  "The screen runs at 120Hz.",
  "Scrolling feels instant.",
  "And it weighs just 187g.",
  "Buy it if you want a light phone that lasts.",
];

test("speakUnits: units read aloud, captions keep the standard unit; markup and plain words untouched", () => {
  assert.equal(speakUnits("A 5000mAh battery and 120 Hz."), "A [5000 milliamp hours|5000 mAh] battery and [120 hertz|120 Hz].");
  assert.equal(speakUnits("200MP camera, 3.2 GHz chip", "hinglish"), "[200 megapixel|200 MP] camera, [3.2 gigahertz|3.2 GHz] chip");
  assert.equal(speakUnits("Only [five|5] in 2 in a box"), "Only [five|5] in 2 in a box");
  assert.equal(speakUnits("It weighs 187g and has 2 GB"), "It weighs [187 grams|187 g] and has [2 gigabytes|2 GB]");
  assert.equal(speakUnits("The Galaxy S26 is great"), "The Galaxy S26 is great");
});

test("specLines and cueFor: each spec on the line that names it, in order; the cue is its number", () => {
  assert.deepEqual(specLines(lines, featured), [1, 3, 5, 7]);
  assert.equal(cueFor(lines[3]!, featured[1]!), "5000mAh");
  assert.ok(cueInLine(cueFor(lines[3]!, featured[1]!), lines[3]!));
  assert.equal(cueFor(speakUnits(lines[3]!), featured[1]!), "5000");
  // A spec no line names takes the next free line (never the hook or the last line).
  assert.deepEqual(specLines(["Hook", "a", "b", "End"], [spec("Ports", "USB-C"), spec("Price", "$999")]), [1, 2]);
  assert.deepEqual(specLines(["Hook", "End"], [spec("Ports", "USB-C")]), [-1]);
});

test("countUpOf: one number with a unit counts up; anything else doesn't", () => {
  assert.deepEqual(countUpOf("5000 mAh"), { to: 5000, suffix: " mAh", decimals: 0 });
  assert.deepEqual(countUpOf("1.25kg"), { to: 1.25, suffix: " kg", decimals: 2 });
  assert.deepEqual(countUpOf("187g"), { to: 187, suffix: "g", decimals: 0 });
  assert.equal(countUpOf("Snapdragon 8 Gen 5"), undefined);
  assert.equal(countUpOf("6.7 inch OLED"), undefined);
});

test("showcasePlan: valid plan, hero first, a call-out per spec on its line, the spec grid last; varies by seed", () => {
  const plan = showcasePlan({ lines, featured, product: "Nova X1", kind: "phone", images: [], seed: "2026-12-19:e07" });
  const { callouts, ...p } = plan;
  assert.ok(scenePlanSchema.safeParse(p).success);
  assert.deepEqual(checkPlan(p, lines), []);
  assert.equal(p.scenes[0]!.scene, "ProductShot");
  assert.equal((p.scenes[0]!.props as { angle: string }).angle, "hero");
  assert.equal(p.scenes.at(-1)!.scene, "SpecGrid");
  assert.deepEqual(callouts.map((c) => c.line), [1, 3, 5, 7]);
  assert.equal((p.scenes[3]!.props as { callout: { countTo: number } }).callout.countTo, 5000);
  const other = showcasePlan({ lines, featured, product: "Nova X1", kind: "phone", images: ["gadget/e07-1.png", "gadget/e07-2.png"], seed: "another" });
  assert.equal((other.scenes[1]!.props as { image: string }).image, "gadget/e07-2.png");
});

test("inputs: the gadget, the featured list, sources", () => {
  assert.ok(gadgetInputSchema.safeParse({ name: "Nova X1", images: ["0123456789abcdef.webp"] }).success);
  assert.equal(gadgetInputSchema.safeParse({ name: "N" }).success, false);
  assert.equal(gadgetInputSchema.safeParse({ name: "Nova", images: ["../../etc/passwd"] }).success, false);
  assert.equal(featuredProblem(featured), null);
  assert.match(featuredProblem(featured.slice(0, 3))!, /4 to 8/);
  assert.deepEqual(
    cleanSpecs([
      { name: "Battery", value: "5000 mAh", area: "battery", source: "https://maker.example/specs" },
      { name: "battery", value: "5000 mAh", area: "battery", source: "https://maker.example/specs" },
      { name: "Price", value: "$999", area: "other", source: "http://shop.example" },
    ]).map((s) => s.name),
    ["Battery"],
  );
  const rules = gadgetRules({ name: "Nova X1", featured, review: { status: "approved", at: "" } }, "hinglish");
  assert.match(rules, /1\. Main camera: 200 MP/);
  assert.match(rules, /Hinglish/);
  assert.equal(gadgetRules({ name: "Nova X1" }, "english"), "");
});
