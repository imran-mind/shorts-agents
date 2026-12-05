// Script rules checked in code (not by the model): line count, word counts, the takeaway ending, markup.

export const MAX_LINE_WORDS = 22;

/** Word and line limits for a script, and where its twist goes. */
export interface ScriptShape {
  minWords: number;
  maxWords: number;
  minLines: number;
  maxLines: number;
  /** The line the twist should land on (about 60% of the way through). */
  twistLine: number;
}

/** The shape of a script that runs about `seconds` long at `wordsPerSecond` (pauses included). */
export function scriptShape(seconds: number, wordsPerSecond: number): ScriptShape {
  const words = seconds * wordsPerSecond;
  const minLines = Math.max(3, Math.round(seconds / 5));
  const maxLines = Math.max(minLines + 1, Math.round(seconds / 3.5));
  return {
    minWords: Math.round(words * 0.9),
    maxWords: Math.round(words * 1.1),
    minLines,
    maxLines,
    twistLine: Math.max(1, Math.round(((minLines + maxLines) / 2 - 1) * 0.6)),
  };
}

export interface Script {
  slug: string;
  title: string;
  lines: string[];
}

const MARKUP = /\[([^\]|]*)\|([^\]]*)\]/g;

/** What the voice says: `[spoken|SHOWN]` becomes `spoken`. */
export const spoken = (line: string) => line.replace(MARKUP, "$1");

/** What the captions show: `[spoken|SHOWN]` becomes `SHOWN`. */
export const shown = (line: string) => line.replace(MARKUP, "$2");

/** Spoken words in a line (tokens with a letter or digit). */
export const spokenWords = (line: string) => spoken(line).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

export const totalWords = (lines: string[]) => lines.reduce((sum, l) => sum + spokenWords(l), 0);

/** Every rule the script breaks, as sentences a writer can act on; empty when it passes. */
export function checkScript(script: Script, limits: Omit<ScriptShape, "twistLine">): string[] {
  const failures: string[] = [];
  const { lines } = script;

  if (!/^[a-z0-9]+(?:-[a-z0-9]+){1,2}$/.test(script.slug))
    failures.push(`slug "${script.slug}" must be kebab-case, 2 or 3 words (e.g. "junior-vs-senior")`);
  if (!script.title.trim()) failures.push("title is empty");

  if (lines.length < limits.minLines || lines.length > limits.maxLines)
    failures.push(`${lines.length} lines; it must have ${limits.minLines} to ${limits.maxLines}`);

  const words = totalWords(lines);
  if (words < limits.minWords || words > limits.maxWords)
    failures.push(`${words} spoken words; it must have ${limits.minWords} to ${limits.maxWords}`);

  lines.forEach((line, i) => {
    if (!line.trim()) failures.push(`line ${i} is empty`);
    const n = spokenWords(line);
    if (n > MAX_LINE_WORDS) failures.push(`line ${i} has ${n} words; at most ${MAX_LINE_WORDS}`);
    const outside = line.replace(MARKUP, "");
    if (/\[[^\]]*\]/.test(outside)) failures.push(`line ${i} has an unfilled [slot] or markup without "|": ${line}`);
    else if (/[[\]]/.test(outside)) failures.push(`line ${i} has an unmatched bracket: ${line}`);
  });

  // The last line is the takeaway: a complete sentence, so the Short ends finished (S3.7).
  const last = shown(lines.at(-1) ?? "").trim().replace(/["'”’)]+$/, "");
  if (last && !(/[.!]$/.test(last) && !/\.\.$|…$/.test(last)))
    failures.push(
      `the last line ends with "${last.at(-1)}"; it must be the complete takeaway, one sentence ending with a full stop (not a question or a half sentence)`,
    );

  return failures;
}
