// E36 (S36.6, issue #58): the AI writes a LinkedIn post from the user's profile, pillars, voice and the idea (or a
// pillar topic), and the tick decides which posts are due. ask() is passed in (the API's and the tick's, per user).
import { join } from "node:path";
import { z } from "zod";
import type { LinkedInPost, LinkedInProfile, LiPostType } from "../api/types.ts";
import type { ask as realAsk } from "./llm.ts";
import { LI_POST_TYPES } from "./linkedin.ts";
import { createPrompts } from "./prompts.ts";
import type { Config } from "./schemas.ts";
import { zonedTime } from "./schedule.ts";

/** S36.6: what the AI writes (checked; LinkedIn allows 3,000 characters). */
export const draftSchema = z.object({
  type: z.enum(LI_POST_TYPES),
  about: z.string().max(120),
  text: z.string().min(40).max(3000),
  imageBrief: z.string().max(400),
  slides: z.array(z.string().max(200)).max(10),
  poll: z.object({ question: z.string().max(140), options: z.array(z.string().max(30)).min(2).max(4) }).nullable(),
});
export type Draft = z.infer<typeof draftSchema>;

const LANG = { en: "English", hi: "Hindi (Devanagari script; tech terms and names stay in English)", hinglish: "Hinglish (Hindi in Roman script, mixed with English)" } as const;
const TYPE_RULE: Record<LiPostType, string> = {
  text: "Text only",
  image: "Image + text (one picture)",
  carousel: "PDF carousel (a swipeable document)",
  "multi-image": "Multi-image (2 to 4 pictures)",
  poll: "Poll (a question with 2 to 4 options, plus a short text)",
};

export interface WriterDeps {
  ask: typeof realAsk;
  root: string;
  cfg: () => Config;
  now: () => Date;
}

/** The pillar an AI-picked post comes from: round robin over the user's pillars by how many such posts exist. */
export const pillarFor = (p: LinkedInProfile, pillarPosts: number): string => {
  const x = p.pillars[pillarPosts % Math.max(1, p.pillars.length)];
  return x ? `${x.title}${x.note ? `: ${x.note}` : ""}` : "their expertise";
};

/** S36.6: writes the post as a new AI version; the post goes to "Needs your review". */
export async function writeDraft(d: WriterDeps, profile: LinkedInProfile, post: LinkedInPost, recent: LinkedInPost[], pillar?: string): Promise<LinkedInPost> {
  const c = profile.captured;
  const types = post.type === "auto" ? profile.postTypes : [post.type];
  const text = createPrompts(join(d.root, "prompts"), d.cfg)("linkedin-post", {
    who: [c.name, c.headline, [c.role, c.company].filter(Boolean).join(" at "), c.years !== null ? `${c.years} years of experience` : "", c.location, c.industry, c.about].filter(Boolean).join(" · ") || "a professional",
    expertise: profile.expertise.join(", ") || "not given",
    highlights: c.highlights.map((h) => `- ${h}`).join("\n") || "- none given",
    pillars: profile.pillars.map((x) => `- ${x.title}${x.note ? `: ${x.note}` : ""}`).join("\n") || "- none",
    language: LANG[profile.voice.language],
    tone: profile.voice.tone,
    audience: profile.voice.audience || "people in their field",
    avoid: profile.voice.avoid || "nothing in particular",
    day: post.day,
    type_rule: post.type === "auto" ? `pick the best fit for the topic from: ${types.map((t) => TYPE_RULE[t]).join("; ")}` : TYPE_RULE[post.type],
    types: types.join(", "),
    topic: post.about || `pick a fresh, specific topic from this pillar: ${pillar ?? pillarFor(profile, 0)}`,
    thoughts: post.thoughts || "none: write from their profile",
    recent: recent.map((r) => `"${r.about}"`).slice(-10).join(", ") || "none yet",
  });
  const { data, usage } = await d.ask(text, draftSchema, { label: "drafting your LinkedIn post", system: "You ghost-write LinkedIn posts that sound like the person, never like an AI." });
  const at = d.now().toISOString();
  const type = types.includes(data.type) ? data.type : types[0]!;
  return {
    ...post,
    type,
    about: post.about || data.about,
    status: "review",
    versions: [...post.versions, { n: post.versions.length + 1, by: "ai", text: data.text.trim(), note: "", at, ...extras({ ...data, type }) }],
    current: post.versions.length,
    costUsd: Math.round((post.costUsd + usage.usd) * 1e4) / 1e4,
    updatedAt: at,
  };
}

/** Only the extras the type uses. */
export function extras(d: Pick<Draft, "type" | "imageBrief" | "slides" | "poll">): Pick<LinkedInPost["versions"][number], "imageBrief" | "slides" | "poll"> {
  if (d.type === "image" || d.type === "multi-image") return d.imageBrief.trim() ? { imageBrief: d.imageBrief.trim() } : {};
  if (d.type === "carousel") return { slides: d.slides.filter((s) => s.trim()) };
  if (d.type === "poll" && d.poll) return { poll: d.poll };
  return {};
}

const addDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
const localDay = (tz: string, at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

/**
 * S36.6: the days whose post should be drafted now: a posting day (or a day with an idea) today, tomorrow or the day
 * after, once its "draft ready by" time the day before has passed, and before the day ends. A day that already has a
 * draft (any post past "idea") is never drafted again. The idea for that day, if any, is the one to draft.
 */
export function dueDrafts(p: LinkedInProfile, posts: LinkedInPost[], now: Date, tz: string): { day: string; idea: LinkedInPost | null }[] {
  if (p.step !== "done") return [];
  const today = localDay(tz, now);
  const [hh, mm] = p.rhythm.draftBy.split(":").map(Number) as [number, number];
  const out: { day: string; idea: LinkedInPost | null }[] = [];
  for (let i = 0; i <= 2; i++) {
    const day = addDay(today, i);
    const onDay = posts.filter((x) => x.day === day);
    const idea = onDay.find((x) => x.status === "idea") ?? null;
    if (!p.rhythm.days.includes(weekday(day)) && !idea) continue;
    if (onDay.some((x) => x.status !== "idea")) continue;
    const [y, m, d] = addDay(day, -1).split("-").map(Number) as [number, number, number];
    if (now < zonedTime(tz, y, m - 1, d, hh, mm)) continue;
    out.push({ day, idea });
  }
  return out;
}
