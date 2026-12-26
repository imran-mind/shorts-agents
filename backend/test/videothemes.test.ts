// S50.2 (#188): words are easy to read in every theme (WCAG contrast 4.5 or more).
import assert from "node:assert/strict";
import { test } from "node:test";
import { VIDEO_THEMES } from "../src/lib/ownscript.ts";
import { THEMES } from "../video/src/theme.ts";

const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (a: string, b: string) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

test("video themes: text contrast", () => {
  for (const name of VIDEO_THEMES) {
    const t = THEMES[name]!;
    const captionBg = t.captionBg.startsWith("#") ? t.captionBg : t.bg;
    for (const [ink, back] of [[t.fg, t.bg], [t.muted, t.bg], [t.cardFg, t.card], [t.captionFg, captionBg], [t.hiFg, t.hiBg]] as const) assert.ok(contrast(ink, back) >= 4.5, `${name}: ${ink} on ${back}`);
  }
});
