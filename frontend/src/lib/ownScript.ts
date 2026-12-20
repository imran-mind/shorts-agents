// E42 (issue #112): the pasted script's words, language and length, as the Create page shows them. Mirrors
// backend/src/lib/ownscript.ts (the frontend never imports the backend); the server checks again with its own config.
export const OWN_MAX_CHARS = 4000;
export const OWN_MAX_SECONDS = 120;
export const OWN_MIN_SECONDS = 10;
export const OWN_GREEN_SECONDS = 100;
/** Words a second, the defaults in backend/config.json (english 2.6, hinglish 3.2). */
export const WORDS_PER_SECOND = { english: 2.6, hinglish: 3.2 } as const;

export type OwnLanguage = keyof typeof WORDS_PER_SECOND;
export type LengthStatus = "empty" | "short" | "fits" | "tight" | "long";

/** Plain text: HTML tags removed, line breaks kept. */
export function cleanText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Any Devanagari means Hindi: Hinglish. */
export const detectLanguage = (text: string): OwnLanguage => (/[\u0900-\u097F]/.test(text) ? "hinglish" : "english");

export function estimateSeconds(text: string, language: OwnLanguage): number {
  return Math.round((wordCount(text) / WORDS_PER_SECOND[language]) * 10) / 10;
}

export function lengthStatus(seconds: number, words: number): LengthStatus {
  if (words === 0) return "empty";
  if (seconds < OWN_MIN_SECONDS) return "short";
  if (seconds <= OWN_GREEN_SECONDS) return "fits";
  if (seconds <= OWN_MAX_SECONDS) return "tight";
  return "long";
}

/** The live line under the text area: "≈ 85 sec / 120 sec max · 220 words". */
export function estimateLine(seconds: number, words: number): string {
  return words === 0 ? "" : `≈ ${Math.round(seconds)} sec / ${OWN_MAX_SECONDS} sec max · ${words} words`;
}

/** Why Create is disabled, or null when the script fits. */
export function problemOf(status: LengthStatus, seconds: number): string | null {
  if (status === "empty") return null;
  if (status === "short") return `Your script is about ${Math.round(seconds)} seconds. Add a little more: a Short needs at least ${OWN_MIN_SECONDS} seconds.`;
  if (status === "long") return `Your script is about ${Math.round(seconds)} seconds. Shorten it to fit a ${OWN_MAX_SECONDS}-second Short.`;
  return null;
}
