// The Video drafts week strip: weeks run Monday to Sunday and cross month ends. Pure.
import { addDays, asDate } from "./format.ts";

/** The Monday of the day's week. */
export function weekStart(day: string): string {
  return addDays(day, -((asDate(day).getDay() + 6) % 7));
}

/** The 7 days of the week that starts on `monday`. */
export const weekDays = (monday: string): string[] => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

/** The month name and year of a day: "December 2026". */
export const monthTitle = (day: string) => asDate(day).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

/**
 * The day a key moves to: ←/→ one day (into the next or previous week), PageUp/PageDown a week,
 * Home/End the week's Monday/Sunday; null for other keys.
 */
export function moveDay(day: string, key: string): string | null {
  switch (key) {
    case "ArrowLeft": return addDays(day, -1);
    case "ArrowRight": return addDays(day, 1);
    case "PageUp": return addDays(day, -7);
    case "PageDown": return addDays(day, 7);
    case "Home": return weekStart(day);
    case "End": return addDays(weekStart(day), 6);
    default: return null;
  }
}
