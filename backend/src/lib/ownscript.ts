// E42 (issue #112): "Use my own script". The creator's own words are the script: this file cleans the pasted text,
// estimates how long it takes to say, checks it fits a Short and splits it into the script's lines. No AI writes it.
import { z } from "zod";
import { CAPTION_STYLE_IDS, EDIT_STYLE_IDS } from "./editing.ts";
import { slugOf } from "./recording.ts";

export const OWN_SCRIPT_LANGUAGES = ["english", "hinglish"] as const;
export type OwnScriptLanguage = (typeof OWN_SCRIPT_LANGUAGES)[number];

/** The longest pasted script (characters) and the Short's limits (seconds). Issue #112 follow-up: up to 2:58. */
export const OWN_SCRIPT_MAX_CHARS = 5000;
export const OWN_SCRIPT_MAX_SECONDS = 178;
export const OWN_SCRIPT_MIN_SECONDS = 10;
/** Up to this many seconds the estimate is green; above it, amber until the maximum. */
export const OWN_SCRIPT_GREEN_SECONDS = 150;

/** What the API and the run accept. Text is cleaned with cleanScriptText before any use. */
/** E50 S50.2: the new app's four themes; the first is the default. */
export const VIDEO_THEMES = ["bright", "night", "chalkboard", "notebook"] as const;
export type VideoTheme = (typeof VIDEO_THEMES)[number];

export const ownScriptInputSchema = z.object({
  text: z.string().max(OWN_SCRIPT_MAX_CHARS),
  title: z.string().max(120).optional(),
  language: z.enum(OWN_SCRIPT_LANGUAGES).optional(),
  /** E50 (#188): the video theme the creator picked. */
  theme: z.enum(VIDEO_THEMES).optional(),
  /** E50 (#189): the caption style. */
  captions: z.enum(CAPTION_STYLE_IDS).optional(),
  editing: z.enum(EDIT_STYLE_IDS).optional(),
});
export type OwnScriptInput = z.infer<typeof ownScriptInputSchema>;

/** Plain text: HTML tags and formatting removed, line breaks kept, Devanagari untouched. */
export function cleanScriptText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Any Devanagari in the text means Hindi: the Hinglish speaking rate (it is also the faster of the two). */
export function detectLanguage(text: string): OwnScriptLanguage {
  return /[\u0900-\u097F]/.test(text) ? "hinglish" : "english";
}

export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** The script's lines: each paragraph, split at sentence ends (. ! ? and the Devanagari danda). Never empty. */
export function splitLines(text: string): string[] {
  return text
    .split("\n")
    .flatMap((paragraph) => paragraph.split(/(?<=[.!?।])\s+/))
    .map((s) => s.trim())
    .filter(Boolean);
}

export type LengthStatus = "empty" | "short" | "fits" | "tight" | "long";

export interface OwnScriptCheck {
  words: number;
  seconds: number;
  status: LengthStatus;
}

/**
 * How long the text takes to say at the language's speaking rate (words a second, from config). `fits` is up to
 * the green limit, `tight` up to the maximum, `long` over it. Too short is `short`.
 */
export function checkOwnScript(text: string, wordsPerSecond: number): OwnScriptCheck {
  const words = wordCount(text);
  const seconds = words / wordsPerSecond;
  let status: LengthStatus;
  if (words === 0) status = "empty";
  else if (seconds < OWN_SCRIPT_MIN_SECONDS) status = "short";
  else if (seconds <= OWN_SCRIPT_GREEN_SECONDS) status = "fits";
  else if (seconds <= OWN_SCRIPT_MAX_SECONDS) status = "tight";
  else status = "long";
  return { words, seconds: Math.round(seconds * 10) / 10, status };
}

/** The message the API and the run give when the text can't be made into a Short. Null when it can. */
export function lengthProblem(check: OwnScriptCheck): string | null {
  if (check.status === "empty") return "Paste your script first";
  if (check.status === "short") return `Your script is about ${Math.round(check.seconds)} seconds. Add a little more: a Short needs at least ${OWN_SCRIPT_MIN_SECONDS} seconds.`;
  if (check.status === "long") return `Your script is about ${Math.round(check.seconds)} seconds. Shorten it to fit a 2:58 Short.`;
  return null;
}

/**
 * After the voice-over is made: the final video is never longer than the maximum, and words are never cut.
 * Null when the voice fits; else the message the run stops with.
 */
export function voiceProblem(voiceSeconds: number): string | null {
  if (voiceSeconds <= OWN_SCRIPT_MAX_SECONDS) return null;
  return `Your recorded voice-over runs ${Math.round(voiceSeconds)} seconds, past the 2:58 limit. Nothing was cut: shorten the script and make the video again.`;
}

/** The script the video is made from: the creator's title (or the start of the first line), and their lines. */
export function scriptFromText(text: string, title?: string): { slug: string; title: string; lines: string[] } {
  const lines = splitLines(text);
  const chosen = title?.trim() || lines[0]!.split(/\s+/).slice(0, 8).join(" ");
  return { slug: slugOf(chosen) || "my-script", title: chosen, lines };
}
