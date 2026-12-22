// E36 (issue #50): the LinkedIn posts workspace's domain: the profile (one per user) and its posts, their schemas,
// defaults and rules, and the store they live in (MongoDB in lib/db.ts, memory in tests). No AI calls here: the API
// builds the prompts from prompts/linkedin-*.md and calls ask() with the schemas below.
import { z } from "zod";
import { randomBytes } from "node:crypto";
import type { LinkedInPost, LinkedInProfile, LiCaptured, LiPostType } from "../api/types.ts";

export const LI_POST_TYPES = ["text", "image", "image-only", "carousel", "multi-image", "poll"] as const satisfies readonly LiPostType[];
export const LI_LANGUAGES = ["en", "hi", "hinglish"] as const;
/** S36.1: the profile PDF LinkedIn exports (Profile → Resources → Save to PDF) is well under this. */
export const PDF_MAX_BYTES = 5 * 1024 * 1024;

/** True when the bytes start like a PDF (the content type alone is the browser's guess). */
export const isPdf = (head: Uint8Array): boolean => Buffer.from(head.subarray(0, 5)).toString("latin1") === "%PDF-";

const line = (max: number) => z.string().max(max);

/** What the AI captures from the PDF or the typed lines (S36.1). Strings may be empty when the source doesn't say. */
export const capturedSchema = z.object({
  name: line(80),
  headline: line(220),
  role: line(120),
  company: line(120),
  years: z.number().int().min(0).max(60).nullable(),
  location: line(120),
  industry: line(120),
  highlights: z.array(line(240)).max(6),
  about: line(600),
});
export const captureSchema = z.object({
  captured: capturedSchema,
  expertise: z.array(line(60)).max(15),
  pillars: z.array(z.object({ title: line(60), note: line(160) })).max(3),
  /** False when the file or text isn't someone's profile (a menu, a blank page). */
  isProfile: z.boolean(),
});
export type Capture = z.infer<typeof captureSchema>;

const EMPTY: LiCaptured = { name: "", headline: "", role: "", company: "", years: null, location: "", industry: "", highlights: [], about: "" };

/** A new user's LinkedIn profile: nothing captured yet, sensible rhythm (Mon, Wed, Fri; draft ready 8 PM the day before). */
export function emptyProfile(now: Date): LinkedInProfile {
  return {
    source: null,
    step: "profile",
    captured: { ...EMPTY },
    expertise: [],
    pillars: [],
    voice: { language: "en", tone: "Friendly expert", audience: "", avoid: "" },
    postTypes: ["text", "image", "image-only"],
    rhythm: { days: [0, 2, 4], draftBy: "20:00", askAt: null, remind: "evening", notify: { email: true, telegram: false } },
    updatedAt: now.toISOString(),
  };
}

/** S36.1: what the AI captured goes into the profile; the user's own voice and settings stay as they were. */
export function applyCapture(p: LinkedInProfile, c: Capture, source: "pdf" | "typed", now: Date): LinkedInProfile {
  const clean = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];
  return {
    ...p,
    source,
    step: p.step === "profile" ? "review" : p.step,
    captured: { ...c.captured, highlights: clean(c.captured.highlights) },
    expertise: clean(c.expertise),
    // A newer PDF keeps the pillars the user already has; the first one takes the AI's suggestions.
    pillars: p.pillars.length ? p.pillars : c.pillars.filter((x) => x.title.trim()),
    updatedAt: now.toISOString(),
  };
}

/** S36.2: what the review page (Profile & voice) saves. Everything the user sees there, checked. */
export const profileInputSchema = z.object({
  captured: capturedSchema.extend({ highlights: z.array(line(240)).max(8) }),
  expertise: z.array(z.string().trim().min(1).max(60)).max(20),
  pillars: z.array(z.object({ title: z.string().trim().min(1, "Give each pillar a title").max(60), note: line(160) })).min(1, "Keep at least one content pillar").max(6),
  voice: z.object({ language: z.enum(LI_LANGUAGES), tone: z.string().trim().min(1).max(40), audience: line(200), avoid: line(200) }),
});
export type ProfileInput = z.infer<typeof profileInputSchema>;

/** S36.2: the reviewed profile; the first save in setup moves on to step 3 (post types). */
export function applyReview(p: LinkedInProfile, input: ProfileInput, now: Date): LinkedInProfile {
  const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];
  return {
    ...p,
    source: p.source ?? "typed",
    step: p.step === "profile" || p.step === "review" ? "types" : p.step,
    captured: { ...input.captured, highlights: uniq(input.captured.highlights) },
    expertise: uniq(input.expertise),
    pillars: input.pillars,
    voice: input.voice,
    updatedAt: now.toISOString(),
  };
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** S36.4: post types and the posting rhythm, with how to be told a draft is ready. */
export const settingsInputSchema = z.object({
  postTypes: z.array(z.enum(LI_POST_TYPES)).min(1, "Pick at least one post type").max(LI_POST_TYPES.length),
  rhythm: z.object({
    days: z.array(z.number().int().min(0).max(6)).min(1, "Pick at least one day to post").max(7),
    draftBy: z.string().regex(HHMM, "Pick a time for the draft"),
    askAt: z.string().regex(HHMM).nullable(),
    remind: z.enum(["evening", "morning", "never"]),
    notify: z.object({ email: z.boolean(), telegram: z.boolean() }),
  }),
});
export type SettingsInput = z.infer<typeof settingsInputSchema>;

/** S36.4: saving post types and rhythm finishes setup (the calendar opens next). */
export function applySettings(p: LinkedInProfile, input: SettingsInput, now: Date): LinkedInProfile {
  return {
    ...p,
    step: p.step === "types" ? "done" : p.step,
    postTypes: LI_POST_TYPES.filter((t) => input.postTypes.includes(t)),
    rhythm: { ...input.rhythm, days: [...new Set(input.rhythm.days)].sort() },
    updatedAt: now.toISOString(),
  };
}

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** S36.5: an idea on the calendar (a new one, or the fields of one that change). */
export const ideaInputSchema = z.object({
  day: z.string().regex(DAY, "Pick a day"),
  type: z.enum([...LI_POST_TYPES, "auto"]),
  about: z.string().trim().min(3, "Say what the post is about").max(300),
  thoughts: z.string().trim().max(2000).default(""),
});
export const ideaEditSchema = ideaInputSchema.partial().extend({ id: z.string().regex(/^[0-9a-f]{16}$/) });

const POST_ID = z.string().regex(/^[0-9a-f]{16}$/);
/** S36.8: the review page's actions. */
export const refineSchema = z.object({ id: POST_ID, thoughts: z.string().trim().min(3, "Say what to change").max(1000) });
export const textEditSchema = z.object({
  id: POST_ID,
  text: z.string().trim().min(1, "The post is empty").max(3000, "LinkedIn allows 3,000 characters"),
  imageBrief: z.string().trim().max(400).optional(),
  slides: z.array(z.string().trim().max(200)).max(10).optional(),
  poll: z.object({ question: z.string().trim().min(1).max(140), options: z.array(z.string().trim().min(1).max(30)).min(2).max(4) }).optional(),
});
export const restoreSchema = z.object({ id: POST_ID, n: z.number().int().min(1) });

/** S36.10: "Mark as posted" with the post's link on LinkedIn (https, linkedin.com or a subdomain, no credentials). */
export function linkedinUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    if (u.hostname !== "linkedin.com" && !u.hostname.endsWith(".linkedin.com")) return null;
    if (u.pathname === "/" || u.pathname === "") return null;
    return u.toString();
  } catch {
    return null;
  }
}
export const postedSchema = z.object({ id: POST_ID, link: z.string().max(500).transform((s, ctx) => linkedinUrl(s) ?? (ctx.addIssue({ code: "custom", message: "Paste the post's linkedin.com link" }), z.NEVER)) });

/** S36.5: a new idea for a day. */
export function newIdea(input: z.infer<typeof ideaInputSchema>, now: Date): LinkedInPost {
  const at = now.toISOString();
  return { id: randomBytes(8).toString("hex"), day: input.day, type: input.type, about: input.about, thoughts: input.thoughts, status: "idea", source: "calendar", versions: [], current: 0, approvedAt: null, postedAt: null, link: null, emailedAt: null, remindedAt: null, costUsd: 0, createdAt: at, updatedAt: at };
}

/** Where LinkedIn profiles and posts are kept, per user. Every call is scoped to one userId. */
export interface LinkedInStore {
  profile(userId: string): Promise<LinkedInProfile | null>;
  saveProfile(userId: string, profile: LinkedInProfile): Promise<void>;
  /** This user's posts with from <= day <= to (both "YYYY-MM-DD", either may be omitted), by day. */
  posts(userId: string, from?: string, to?: string): Promise<LinkedInPost[]>;
  post(userId: string, id: string): Promise<LinkedInPost | null>;
  savePost(userId: string, post: LinkedInPost): Promise<void>;
  deletePost(userId: string, id: string): Promise<boolean>;
}

/** Tests and the e2e fixture: the same store in memory. */
export function memoryLinkedIn(): LinkedInStore {
  const profiles = new Map<string, LinkedInProfile>();
  const posts = new Map<string, LinkedInPost & { userId: string }>();
  const copy = <T>(x: T): T => structuredClone(x);
  const strip = ({ userId: _, ...p }: LinkedInPost & { userId: string }): LinkedInPost => copy(p);
  return {
    profile: async (u) => (profiles.has(u) ? copy(profiles.get(u)!) : null),
    saveProfile: async (u, p) => void profiles.set(u, copy(p)),
    posts: async (u, from, to) =>
      [...posts.values()]
        .filter((p) => p.userId === u && (!from || p.day >= from) && (!to || p.day <= to))
        .sort((a, b) => a.day.localeCompare(b.day) || a.createdAt.localeCompare(b.createdAt))
        .map(strip),
    post: async (u, id) => {
      const p = posts.get(id);
      return p && p.userId === u ? strip(p) : null;
    },
    savePost: async (u, p) => {
      const had = posts.get(p.id);
      if (had && had.userId !== u) throw new Error("not this user's post");
      posts.set(p.id, { ...copy(p), userId: u });
    },
    deletePost: async (u, id) => posts.get(id)?.userId === u && posts.delete(id),
  };
}
