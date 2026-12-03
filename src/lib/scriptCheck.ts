// Script rules checked in code (not by the model): line count, word counts, the loop ending, markup.

export const MIN_LINES = 12;
export const MAX_LINES = 16;
export const MAX_LINE_WORDS = 22;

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
export function checkScript(script: Script, limits: { minWords: number; maxWords: number }): string[] {
  const failures: string[] = [];
  const { lines } = script;

  if (!/^[a-z0-9]+(?:-[a-z0-9]+){1,2}$/.test(script.slug))
    failures.push(`slug "${script.slug}" must be kebab-case, 2 or 3 words (e.g. "junior-vs-senior")`);
  if (!script.title.trim()) failures.push("title is empty");

  if (lines.length < MIN_LINES || lines.length > MAX_LINES)
    failures.push(`${lines.length} lines; it must have ${MIN_LINES} to ${MAX_LINES}`);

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

  const last = lines.at(-1)?.trim() ?? "";
  if (/(?<!\.)[.!?]$/.test(last) && !/\.\.\.$|…$/.test(last))
    failures.push(`the last line ends with "${last.at(-1)}"; it must be a half sentence that runs back into line 0`);

  return failures;
}
