// Live lines: what a step is doing right now (a web search, a YouTube lookup, a file Claude edits), printed for the
// dashboard's Live logs and the console. Never saved in the run file: state.note() keeps the short history.
let sink: (line: string) => void = (line) => console.log(`  ${line}`);

export const live = (line: string): void => sink(line);

/** Tests capture (or silence) live lines; returns the previous sink. */
export function setLive(fn: (line: string) => void): (line: string) => void {
  const before = sink;
  sink = fn;
  return before;
}
