// A made-up episode with even word timing: the placeholder in Studio, and the scene gallery's base.
import type { EpisodeProps, Timing } from "./types.ts";

const LINES = [
  "You've shipped this bug a hundred times. Do you know why?",
  "Picture a checkout button and a slow network.",
  "You tap once. Nothing happens. You tap again.",
  "Two requests leave your phone.",
  "But here's the part everybody gets wrong.",
  "and that's exactly why the second order",
];

/** Even timing: 0.36 s a word, 0.3 s between lines. */
export function evenTiming(lines: string[], secondsPerWord = 0.36, gap = 0.3): Timing {
  const words: Timing["words"] = [];
  const spans: Timing["lines"] = [];
  let t = 0.05;
  lines.forEach((line, i) => {
    const s = t;
    for (const w of line.split(/\s+/).filter(Boolean)) {
      words.push({ text: w, shown: w, start: t, end: t + secondsPerWord * 0.9, line: i });
      t += secondsPerWord;
    }
    spans.push({ s, e: t });
    t += gap;
  });
  return { words, lines: spans, duration: t };
}

export const SAMPLE: EpisodeProps = {
  id: "placeholder",
  script: { slug: "placeholder", title: "Placeholder episode", lines: LINES, style: "box-world", music: null },
  timing: evenTiming(LINES),
  plan: null,
};
