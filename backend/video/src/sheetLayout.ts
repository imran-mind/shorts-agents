// Contact sheet geometry (pure, so the main package's tests can import it).
import { HEIGHT, WIDTH } from "./layout.ts";

export const TILE_SCALE = 0.25;
export const TILE_W = WIDTH * TILE_SCALE;
export const TILE_H = HEIGHT * TILE_SCALE;
export const LABEL_H = 34;
export const GAP = 6;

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

export const sheetSize = (n: number) => {
  const { cols, rows } = grid(n);
  return { width: cols * (TILE_W + GAP) + GAP, height: rows * (TILE_H + LABEL_H + GAP) + GAP };
};
