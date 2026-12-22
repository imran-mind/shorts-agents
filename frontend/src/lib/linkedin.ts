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

/** S36.11: Image + text posts carry a picture. */
export const wantsImage = (type: string) => type === "image" || type === "image-only" || type === "multi-image";
/** The picture's address; the file name makes a new picture a new address (no stale cache). */
export const imageUrl = (id: string, n: number, file: string) => `/api/linkedin/posts/image?id=${encodeURIComponent(id)}&n=${n}&f=${encodeURIComponent(file)}`;
export const PHOTO_MAX_MB = 8;
/** Why a chosen photo can't be used, or null. */
export function photoProblem(file: { type: string; size: number }): string | null {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return "Choose a PNG, JPEG or WebP photo";
  if (file.size === 0) return "That file is empty";
  if (file.size > PHOTO_MAX_MB * 1024 * 1024) return `The photo is too big: the limit is ${PHOTO_MAX_MB} MB`;
  return null;
}
/** The download name for a post's picture, e.g. linkedin-2026-12-14.png. */
export const imageDownloadName = (day: string, file: string) => `linkedin-${day}.${file.split(".").pop() ?? "png"}`;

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
  ["image", "Image + text", "A post with one picture and the post text: a photo, chart or quote card."],
  ["image-only", "Image only", "One picture with a short caption under it. Nothing else to read."],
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

/** S36.7: the Drafts page's tabs, and which statuses each one shows. */
export const DRAFT_TABS = [
  ["review", "Needs review"],
  ["approved", "Approved"],
  ["posted", "On LinkedIn"],
  ["all", "All"],
] as const;
export type DraftTab = (typeof DRAFT_TABS)[number][0];

type PostLike = { day: string; status: keyof typeof STATUS; versions: { text: string }[]; current: number; about: string };

export function inTab<P extends PostLike>(posts: P[], tab: DraftTab): P[] {
  const list = tab === "all" ? posts : posts.filter((p) => p.status === tab);
  // Waiting work soonest first; what's posted newest first.
  return [...list].sort((a, b) => (tab === "posted" ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day)));
}

export function tabCounts(posts: PostLike[]): Record<DraftTab, number> {
  return { review: inTab(posts, "review").length, approved: inTab(posts, "approved").length, posted: inTab(posts, "posted").length, all: posts.length };
}

/** The post's first lines (its current version, else the idea), cut at about 160 characters. */
export function firstLines(p: PostLike, max = 160): string {
  const text = (p.versions[p.current]?.text ?? p.about).trim().split("\n").filter((l) => l.trim()).slice(0, 2).join(" ");
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** The next posting day from today on (today included) that has no post yet; else the next free day of any kind. */
export function nextFreeDay(today: string, postingDays: number[], posts: { day: string }[]): string {
  const taken = new Set(posts.map((p) => p.day));
  for (let i = 0; i < 60; i++) {
    const d = addDays(today, i);
    if (!taken.has(d) && (postingDays.length === 0 || postingDays.includes(weekdayOf(d)))) return d;
  }
  return today;
}

/** S36.8: LinkedIn folds a post after about 210 characters or 3 lines; the rest is behind "…see more". */
export function foldAt(text: string, max = 210): { head: string; more: boolean } {
  const lines = text.split("\n");
  let head = lines.slice(0, 3).join("\n");
  if (head.length > max) head = head.slice(0, max).replace(/\s+\S*$/, "");
  return { head, more: head.length < text.trimEnd().length };
}

/** "v1 · AI", "v2 · With your thoughts", "v3 · Your edit" */
export const versionName = (v: { n: number; by: "ai" | "thoughts" | "edit" }): string => `v${v.n} · ${v.by === "ai" ? "AI" : v.by === "thoughts" ? "With your thoughts" : "Your edit"}`;

/** S36.8: the quick refine chips. */
export const REFINE_CHIPS = ["Make it shorter", "More personal", "Add a question at the end", "Simpler words"] as const;
