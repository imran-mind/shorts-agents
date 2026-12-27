// E51 S51.2 (#195): what each platform shows of a draft. Pure. The counting is the same as the server's
// (backend/src/lib/platformrules.ts; a backend test compares them).
import type { AppPost, PostPlatform } from "../../../backend/src/api/types.ts";

/** What is written under (or over) the pictures on this platform. */
export function postedText(p: Pick<AppPost, "kind" | "title" | "text">, on: PostPlatform): string {
  const words = p.text[on] ?? "";
  // X has no title field; a text post's title is its first line.
  const titled = on === "x" || ((p.kind === "text" || p.kind === "short") && on !== "youtube");
  return titled ? [p.title, words].filter(Boolean).join("\n") : words;
}

/** The page numbers (from 0) a platform shows of `count` pages: X takes four, the first two and the last two. */
export function pagesOn(on: PostPlatform, count: number): number[] {
  const all = Array.from({ length: count }, (_, i) => i);
  return on === "x" && count > 4 ? [0, 1, count - 2, count - 1] : all;
}

const LIGHT: [number, number][] = [[0, 4351], [8192, 8205], [8208, 8223], [8242, 8247]];
const URL_RE = /https?:\/\/[^\s]+/g;
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;
export function xLength(text: string): number {
  let n = (text.match(URL_RE)?.length ?? 0) * 23;
  for (const { segment } of new Intl.Segmenter().segment(text.normalize("NFC").replace(URL_RE, ""))) {
    if (EMOJI.test(segment) && !/^[0-9#*©®™]$/.test(segment)) n += 2;
    else for (const ch of segment) n += LIGHT.some(([a, b]) => ch.codePointAt(0)! >= a && ch.codePointAt(0)! <= b) ? 1 : 2;
  }
  return n;
}
