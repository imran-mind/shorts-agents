// E36 (issue #50): the LinkedIn workspace's pure helpers (checks before an upload, words), with node:test files.
import { addDays } from "./format.ts";
import { weekDays, weekStart } from "./calendar.ts";

export const PDF_MAX_MB = 5;

/** S36.1: why a chosen file can't be the profile PDF, or null when it can go. */
export function pdfProblem(file: { name: string; type: string; size: number }): string | null {
  const pdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (!pdf) return "Choose the PDF LinkedIn made (Profile.pdf)";
  if (file.size === 0) return "That file is empty";
  if (file.size > PDF_MAX_MB * 1024 * 1024) return `The PDF is too big: the limit is ${PDF_MAX_MB} MB`;
  return null;
}

/** The setup steps, as the stepper shows them. */
export const SETUP_STEPS = [
  ["profile", "Your profile"],
  ["review", "Review"],
  ["types", "Post types"],
] as const;

/** S36.2: the voice choices on Profile & voice. */
export const LANGUAGES = [
  ["en", "English"],
  ["hi", "Hindi"],
  ["hinglish", "Hinglish"],
] as const;
export const TONES = ["Friendly expert", "Story-teller", "Straight to the point", "Thoughtful"] as const;

/** S36.2: a skill typed into "+ Add": trimmed, at most 60 characters, never twice (any case). */
export function addChip(list: string[], raw: string): string[] {
  const v = raw.trim().slice(0, 60);
  if (!v || list.some((x) => x.toLowerCase() === v.toLowerCase())) return list;
  return [...list, v];
}

/** S36.4: the post types, as the cards show them. */
export const POST_TYPES = [
  ["text", "Text only", "A story or lesson in a few short paragraphs."],
  ["image", "Image + text", "A post with one picture: a photo, chart or quote card."],
  ["carousel", "PDF carousel", "A swipeable document: 5–8 slides that teach one thing."],
  ["multi-image", "Multi-image", "Two to four pictures that tell one story."],
  ["poll", "Poll", "A question with 2–4 options to start a conversation."],
] as const;
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** "3 posts a week. 3 to 5 is a good start." under the day picker. */
export function rhythmLine(days: number): string {
  const n = `${days} ${days === 1 ? "post" : "posts"} a week.`;
  return days > 5 ? `${n} That's a lot: 3 to 5 keeps the quality up.` : `${n} 3 to 5 is a good start.`;
}

/** S36.5: Monday-first weeks covering the month of `day` (each week 7 "YYYY-MM-DD"). */
export function monthWeeks(day: string): string[][] {
  const first = `${day.slice(0, 7)}-01`;
  const [y, m] = first.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const weeks: string[][] = [];
  for (let d = weekStart(first); d <= last; d = addDays(d, 7)) weeks.push(weekDays(d));
  return weeks;
}

/** Monday 0 … Sunday 6 for a "YYYY-MM-DD". */
export const weekdayOf = (day: string): number => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

/** The same day one month on (or back), clamped to the month's length. */
export function addMonths(day: string, n: number): string {
  const [y, m] = day.split("-").map(Number) as [number, number];
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return t.toISOString().slice(0, 10);
}

/** S36.5: the calendar's status names and their order in the legend. */
export const STATUS = { idea: "Idea", review: "Needs your review", approved: "Approved", posted: "On LinkedIn" } as const;

/** "Mon 14 Dec" */
export const dayLabel = (day: string): string => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
