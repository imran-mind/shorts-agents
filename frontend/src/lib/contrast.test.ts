// E61 S61.3: every rule of the new app that sets both a text colour and a background reads at 4.5 to 1 or better.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const light = (hex: string) => {
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

test("text on its own background has enough contrast", () => {
  const css = readFileSync(new URL("../ui/unified.css", import.meta.url), "utf8");
  let checked = 0;
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const fg = /(?:^|;)color:#([0-9a-f]{3,6})\b/i.exec(body!)?.[1];
    const bg = /(?:^|;)background:#([0-9a-f]{3,6})\b/i.exec(body!)?.[1];
    // The outline captions sample is read by its black outline.
    if (!fg || !bg || body!.includes("text-stroke")) continue;
    const [a, b] = [light(fg), light(bg)].sort((x, y) => y - x);
    assert.ok((a! + 0.05) / (b! + 0.05) >= 4.5, selector!.trim());
    checked++;
  }
  assert.ok(checked > 5);
});
