// E42 (issue #112): "Use my own script". The creator's own words are the script: this file cleans the pasted text,
// estimates how long it takes to say, checks it fits a Short and splits it into the script's lines. No AI writes it.
import { z } from "zod";
import { slugOf } from "./recording.ts";

export const OWN_SCRIPT_LANGUAGES = ["english", "hinglish"] as const;
export type OwnScriptLanguage = (typeof OWN_SCRIPT_LANGUAGES)[number];

/** The longest pasted script (characters) and the Short's limits (seconds), from the issue. */
export const OWN_SCRIPT_MAX_CHARS = 4000;
export const OWN_SCRIPT_MAX_SECONDS = 120;
export const OWN_SCRIPT_MIN_SECONDS = 10;
/** Up to this many seconds the estimate is green; above it, amber until the maximum. */
export const OWN_SCRIPT_GREEN_SECONDS = 100;

/** What the API and the run accept. Text is cleaned with cleanScriptText before any use. */
export const ownScriptInputSchema = z.object({
  text: z.string().max(OWN_SCRIPT_MAX_CHARS),
  title: z.string().max(120).optional(),
  language: z.enum(OWN_SCRIPT_LANGUAGES).optional(),
  /** Phase 2: wait for the creator's decisions on flagged claims (default on). */
  pauseForReview: z.boolean().optional(),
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
  if (check.status === "long") return `Your script is about ${Math.round(check.seconds)} seconds. Shorten it to fit a ${OWN_SCRIPT_MAX_SECONDS}-second Short.`;
  return null;
}

/** The script the video is made from: the creator's title (or the start of the first line), and their lines. */
export function scriptFromText(text: string, title?: string): { slug: string; title: string; lines: string[] } {
  const lines = splitLines(text);
  const chosen = title?.trim() || lines[0]!.split(/\s+/).slice(0, 8).join(" ");
  return { slug: slugOf(chosen) || "my-script", title: chosen, lines };
}

// ---------- Phase 2 (S42.3): the creator decides on flagged claims ----------

export const FACT_CHOICES = ["fix", "keep", "edit"] as const;
export type FactChoice = (typeof FACT_CHOICES)[number];

/** POST /api/factcheck/review: one decision for each flagged line. */
export const factReviewBodySchema = z.object({
  decisions: z.array(z.object({ line: z.number().int().min(0), choice: z.enum(FACT_CHOICES), text: z.string().max(600).optional() })).max(200),
});
export type FactDecision = z.infer<typeof factReviewBodySchema>["decisions"][number];

export interface FlagLike {
  line: number;
  claim: string;
  problem: string;
  fix: string;
  severity: "major" | "minor";
}

/** The lines with a flag (every severity), in order, that are real lines of the script. */
export function flaggedLines(flags: readonly FlagLike[], lineCount: number): number[] {
  return [...new Set(flags.filter((f) => f.line >= 0 && f.line < lineCount).map((f) => f.line))].sort((a, b) => a - b);
}

/** The verdict shown for a flag: ❌ likely incorrect (major), ⚠️ needs a source (minor). */
export const verdictOf = (f: Pick<FlagLike, "severity">) => (f.severity === "major" ? "incorrect" : "unclear");

export interface FactChange {
  line: number;
  before: string;
  after: string;
  choice: FactChoice;
}

/**
 * Applies the creator's choices. Only flagged lines can change: "fix" takes the suggested fix, "edit" their own
 * text, "keep" leaves the line as written. Every flagged line needs exactly one choice; nothing is changed silently.
 */
export function applyFactDecisions(lines: readonly string[], flags: readonly FlagLike[], decisions: readonly FactDecision[]): { lines: string[]; changes: FactChange[] } {
  const need = flaggedLines(flags, lines.length);
  const by = new Map<number, FactDecision>();
  for (const d of decisions) {
    if (!need.includes(d.line)) throw new Error(`Line ${d.line + 1} has no flagged claim to decide on`);
    if (by.has(d.line)) throw new Error(`Line ${d.line + 1} was decided twice`);
    if (d.choice === "edit" && !(d.text ?? "").trim()) throw new Error(`Line ${d.line + 1}: write your version, or keep the line as it is`);
    by.set(d.line, d);
  }
  const missing = need.filter((l) => !by.has(l));
  if (missing.length) throw new Error(`Decide on every flagged claim (${missing.map((l) => `line ${l + 1}`).join(", ")})`);
  const next = [...lines];
  const changes: FactChange[] = [];
  for (const l of need) {
    const d = by.get(l)!;
    const flag = flags.find((f) => f.line === l)!;
    const after = d.choice === "fix" ? flag.fix.trim() : d.choice === "edit" ? (d.text ?? "").trim() : lines[l]!;
    if (d.choice === "fix" && !after) throw new Error(`Line ${l + 1} has no suggested fix: keep your version or write your own`);
    if (after !== lines[l]) {
      next[l] = after;
      changes.push({ line: l, before: lines[l]!, after, choice: d.choice });
    }
  }
  return { lines: next, changes };
}
