// The live terminal's text handling: chunks of CLI output → lines, each with a colour class. Pure.

export interface Line {
  text: string;
  cls: "" | "step" | "bad" | "good" | "dim" | "auto" | "tool";
}
export const MAX_LINES = 2000;
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

// Live lines (backend lib/live.ts): what a step is doing right now. Their mark says what kind of line it is.
const LIVE_BAD = /^\s*✗/u;
const LIVE_GOOD = /^\s*[✓★]/u;
const LIVE_DIM = /^\s*[·…]/u;
const LIVE_TOOL = /^\s*(?:▸|🔎|📄|📖|✎|🔍|🧩|⚙|\$ )/u;

/**
 * One output line, coloured by what it is: steps bright (the CLI's "> " dropped), errors red, costs dim,
 * live tool lines (searches, pages, files) cyan, finished calls and outliers green.
 */
export function classify(raw: string): Line {
  const s = raw.replace(ANSI, "");
  let cls: Line["cls"] = "";
  if (/^> \S/.test(s) || /^Run \d{4}-\d{2}-\d{2}/.test(s)) cls = "step";
  else if (LIVE_BAD.test(s)) cls = "bad";
  else if (LIVE_GOOD.test(s)) cls = "good";
  else if (LIVE_DIM.test(s)) cls = "dim";
  else if (LIVE_TOOL.test(s)) cls = "tool";
  else if (/\b(failed|error|FAILED|Error)\b|^\s*at /.test(s)) cls = "bad";
  else if (/^Done\b|\bmade e\d+|approved|upload pack/.test(s)) cls = "good";
  else if (/^\s*cost:|\$\d+\.\d\d/.test(s)) cls = "dim";
  else if (/^autorun:/.test(s)) cls = "auto";
  return { text: cls === "step" ? s.replace(/^> /, "") : s, cls };
}

/** Adds a chunk: whole lines become Lines; a trailing partial line stays `open` and joins the next chunk. */
export function append(state: { lines: Line[]; open: string }, text: string): { lines: Line[]; open: string } {
  if (!text) return state;
  const parts = (state.open + text).replace(/\r\n?/g, "\n").split("\n");
  const open = parts.pop() ?? "";
  const lines = [...state.lines, ...parts.map(classify)];
  return { lines: lines.length > MAX_LINES ? lines.slice(-MAX_LINES) : lines, open };
}
