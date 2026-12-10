// Contact sheet geometry (pure, so the main package's tests can import it). Tiles take the episode's layout (E22).
import { DEFAULT_LAYOUT, LAYOUTS, type Layout } from "../../src/lib/layouts.ts";

export const TILE_SCALE = 0.25;
export const LABEL_H = 34;
export const GAP = 6;

/** One tile's size for a layout: the canvas at TILE_SCALE. */
export const tileSize = (layout: Pick<Layout, "width" | "height"> = LAYOUTS[DEFAULT_LAYOUT]) => ({
  w: layout.width * TILE_SCALE,
  h: layout.height * TILE_SCALE,
});

/** n evenly spaced frames, each in the middle of its slice. */
export function sheetFrames(total: number, n: number): number[] {
  const count = Math.max(1, Math.min(n, total));
  return Array.from({ length: count }, (_, k) => Math.min(total - 1, Math.floor(((k + 0.5) * total) / count)));
}

/** Columns × rows for n tiles: as square as possible. */
export function grid(n: number): { cols: number; rows: number } {
  const cols = Math.ceil(Math.sqrt(n));
  return { cols, rows: Math.ceil(n / cols) };
}

export const sheetSize = (n: number, layout?: Pick<Layout, "width" | "height">) => {
  const { cols, rows } = grid(n);
  const t = tileSize(layout);
  return { width: cols * (t.w + GAP) + GAP, height: rows * (t.h + LABEL_H + GAP) + GAP };
};
