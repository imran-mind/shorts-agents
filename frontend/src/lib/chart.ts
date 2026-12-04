// Views-per-Short bar chart layout (Analytics). Pure: the component draws what this returns.
import type { ShortRow } from "@contract";
import { fmt } from "./format.ts";

export interface ChartLayout {
  narrow: boolean;
  grid: { y: number; x1: number; x2: number; label: string }[];
  bars: { x: number; y: number; w: number; h: number; cls: string; title: string; mult: string | null }[];
  soon: { x: number; y: number; text: string }[];
  labels: { x: number; y: number; text: string }[];
  normal: { y: number; hitY: number; x1: number; x2: number } | null;
}

const short = (n: number) => (n >= 1e6 ? `${n / 1e6}M` : n >= 1e3 ? `${n / 1e3}k` : String(n));
export const barClass = (r: ShortRow["result"]) =>
  r === "hit" ? "b-hit" : r === "flop" ? "b-flop" : r === "before" ? "b-before" : r === "normal" || r === "unknown" ? "b-norm" : "b-pend";

/** The last 24 Shorts as bars against a nice round y axis that always shows the 3× hit line. */
export function chartLayout(rows: ShortRow[], normal: number, W: number, H: number): ChartLayout {
  const V = rows.slice(-24);
  const narrow = W < 520;
  const L = narrow ? 34 : 46, R = narrow ? 8 : 70, T = 18, B = 28, pw = W - L - R, ph = H - T - B;
  const top = Math.max(1, ...V.map((v) => v.views ?? 0), normal * 3.3);
  const nice = Math.pow(10, Math.floor(Math.log10(top)));
  const maxY = Math.ceil(top / nice) * nice;
  const y = (v: number) => T + ph - (v / maxY) * ph;
  const bw = V.length ? pw / V.length : pw, gap = Math.max(3, bw * 0.28);
  const out: ChartLayout = { narrow, grid: [], bars: [], soon: [], labels: [], normal: null };
  for (let i = 0; i <= 4; i++) {
    const t = (maxY * i) / 4;
    out.grid.push({ y: y(t), x1: L, x2: L + pw, label: short(Math.round(t)) });
  }
  V.forEach((v, i) => {
    const x = L + i * bw + gap / 2, w = Math.max(2, bw - gap);
    if (v.views != null) {
      out.bars.push({
        x, y: y(v.views), w, h: T + ph - y(v.views), cls: barClass(v.result),
        title: `${v.episode ? `${v.episode} · ` : ""}${v.title} · ${fmt(v.views)} views`,
        mult: v.result === "hit" && v.multiple != null && !narrow ? `${v.multiple}×` : null,
      });
    } else out.soon.push({ x: x + w / 2, y: T + ph - 8, text: narrow ? "…" : "soon" });
    if (v.episode && (!narrow || i % 2 === 0)) out.labels.push({ x: x + w / 2, y: H - 8, text: v.episode });
  });
  if (normal) out.normal = { y: y(normal), hitY: y(normal * 3), x1: L, x2: L + pw };
  return out;
}
