// Calendar keyboard moves (Video drafts). Pure.
import { asDate, pad } from "./format.ts";

const MOVES: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -99, End: 99 };
export const isMoveKey = (key: string) => key in MOVES;

/** The day a key moves to within the month (clamped to its first and last day); null for other keys. */
export function moveDay(day: string, key: string): string | null {
  if (!(key in MOVES)) return null;
  const month = day.slice(0, 7);
  const f = asDate(`${month}-01`);
  const last = new Date(f.getFullYear(), f.getMonth() + 1, 0).getDate();
  const d = Math.min(last, Math.max(1, Number(day.slice(8)) + MOVES[key]!));
  return `${month}-${pad(d)}`;
}
