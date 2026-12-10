// E22: video layouts — the config, the run's layout, the CLI option, settings and drafts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LAYOUT, LAYOUT_IDS, LAYOUTS, layoutOf } from "../src/lib/layouts.ts";
import { parseRunArgs } from "../src/lib/args.ts";
import { applySettings, layoutOptions, runLayout, settingsInputSchema } from "../src/lib/settings.ts";
import { configSchema } from "../src/lib/schemas.ts";
import { draftsOf } from "../src/api/drafts.ts";
import { grid, sheetSize, tileSize } from "../video/src/sheetLayout.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RunData } from "../src/lib/schemas.ts";

test("layouts: reel is the default and the size every video had; each layout's areas fit its canvas", () => {
  assert.equal(DEFAULT_LAYOUT, "reel");
  assert.deepEqual([LAYOUTS.reel.width, LAYOUTS.reel.height, LAYOUTS.reel.ratio], [1080, 1920, "9:16"]);
  assert.deepEqual([LAYOUTS.desktop.width, LAYOUTS.desktop.height, LAYOUTS.desktop.ratio], [1920, 1080, "16:9"]);
  // The reel keeps the safe areas it always had, so existing videos render the same.
  assert.deepEqual(LAYOUTS.reel.safe, { artTop: 180, artBottom: 1340, captionTop: 1400, captionBottom: 1640, margin: 80, overlayTop: 90 });
  for (const id of LAYOUT_IDS) {
    const l = LAYOUTS[id];
    assert.equal(l.id, id);
    const s = l.safe;
    assert.ok(s.overlayTop < s.artTop && s.artTop < s.artBottom && s.artBottom <= s.captionTop && s.captionTop < s.captionBottom && s.captionBottom <= l.height, id);
    assert.ok(2 * s.margin < l.width, id);
    assert.ok(l.caption.maxLines <= 2 && l.caption.sizes[0] >= l.caption.sizes[2], id);
    assert.ok(l.art.scale > 0 && l.art.scale <= 1 && l.motion > 0, id);
  }
  assert.equal(layoutOf(undefined).id, "reel");
  assert.equal(layoutOf("square").id, "reel");
  assert.equal(layoutOf("desktop").id, "desktop");
  assert.deepEqual(layoutOptions().map((o) => [o.id, o.frame]), [["reel", "phone"], ["desktop", "monitor"]]);
});

test("layouts: --layout on run, the run's layout over the default, settings save it", () => {
  assert.deepEqual(parseRunArgs(["--new", "--layout", "desktop"]), { fresh: true, layout: "desktop" });
  assert.throws(() => parseRunArgs(["--layout", "square"]), /Unknown option "--layout"/);
  const cfg = { video: { layout: "reel" } } as Parameters<typeof runLayout>[1];
  assert.equal(runLayout({}, cfg), "reel");
  assert.equal(runLayout({ layout: "desktop" }, cfg), "desktop");
  assert.equal(runLayout({ layout: "nope" }, { video: { layout: "desktop" } } as Parameters<typeof runLayout>[1]), "desktop");
  assert.ok(settingsInputSchema.safeParse({ layout: "desktop" }).success);
  assert.equal(settingsInputSchema.safeParse({ layout: "square" }).success, false);
  const raw: Record<string, unknown> = { video: { engine: "kokoro" } };
  applySettings(raw, { layout: "desktop" });
  assert.deepEqual(raw.video, { engine: "kokoro", layout: "desktop" });
});

test("layouts: a saved profile without a layout reads as reel (existing users keep what they had)", () => {
  const raw = JSON.parse(readFileSync(join(import.meta.dirname, "..", "config.json"), "utf8")) as { video: Record<string, unknown> };
  delete raw.video.layout;
  assert.equal(configSchema.parse(raw).video.layout, "reel");
});

test("layouts: drafts carry the layout, reel for videos made before layouts", () => {
  const base = { done: [], log: [], costUsd: 0, costs: {}, render: { mp4: "x.mp4" } } as unknown as RunData;
  const items = draftsOf([
    { ...base, date: "2026-12-01", episode: "e01" },
    { ...base, date: "2026-12-02", episode: "e02", layout: "desktop" },
  ] as RunData[]);
  assert.deepEqual(items.map((d) => d.layout), ["reel", "desktop"]);
});

test("layouts: contact sheet tiles take the episode's shape", () => {
  assert.deepEqual(tileSize(), { w: 270, h: 480 });
  assert.deepEqual(tileSize(LAYOUTS.desktop), { w: 480, h: 270 });
  const { cols } = grid(36);
  assert.equal(sheetSize(36, LAYOUTS.desktop).width, cols * (480 + 6) + 6);
});
