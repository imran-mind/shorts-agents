// E49 S49.1 + S49.2 (#181, #182): one draft per kind the user ticked, written for each platform with three titles.
// Length, language, empty text and copies are checked here, not only asked for. Only missing drafts are written.
import { z } from "zod";
import type { AppPost, IdeaSet, PostKind, PostPlatform } from "../api/types.ts";
import type { ask } from "./llm.ts";
import type { JobWork } from "./appjobs.ts";
import { KIND_RULES, X_LIMIT, xLength } from "./platformrules.ts";
import { newPost, postCreateSchema, type PostStore } from "./posts.ts";
import { sourcesBlock } from "./sources.ts";
import { claim, release, type Limits } from "./usage.ts";

export const TITLE_MAX = 100;
const WHAT: Record<PostKind, string> = { video: "the words posted with a short video", text: "a text post", image: "a photo post (the title goes on the picture)", short: "a short post of one surprising line", carousel: "a carousel (the title is its first page)", pdf: "a PDF guide (the title is its first page)" };
const HOW: Record<PostPlatform, string> = {
  linkedin: "linkedin: a few short paragraphs; it may end with a question",
  instagram: "instagram: a caption that ends with 3 to 6 hashtags",
  x: `x: short, so that the title line and this text together stay well under ${X_LIMIT} characters`,
  youtube: "youtube: the video description",
};

const draftSchema = z.strictObject({
  titles: z.array(z.string().min(1).max(TITLE_MAX)).length(3),
  text: z.strictObject({ youtube: z.string().max(3000), linkedin: z.string().max(3000), instagram: z.string().max(2200), x: z.string().max(600) }),
});
export type Draft = z.infer<typeof draftSchema> & { pages?: { title: string; body: string }[] };
/** A carousel and a PDF also get the pages after the title page. */
const pagedSchema = draftSchema.extend({ pages: z.array(z.strictObject({ title: z.string().min(1).max(100), body: z.string().max(300) })).length(4) });
export const paged = (kind: PostKind) => kind === "carousel" || kind === "pdf";

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const SCRIPT: Partial<Record<string, RegExp>> = { ar: /\p{Script=Arabic}/u, hi: /\p{Script=Devanagari}/u, ja: /[\p{Script=Hiragana}\p{Script=Katakana}]/u, ko: /\p{Script=Hangul}/u, zh: /\p{Script=Han}/u };

/** What is wrong with a draft, in words the next try can use; null when it is good. */
export function draftProblem(d: Draft, platforms: PostPlatform[], language: string, earlier: string[]): string | null {
  const texts = platforms.map((p) => d.text[p].trim());
  if (texts.some((t) => !t)) return "A platform's text is empty";
  if (new Set(d.titles.map(norm)).size !== 3) return "The three titles must be really different";
  const all = [...d.titles, ...texts].join(" ");
  if (language === "hinglish" && /\p{Script=Devanagari}/u.test(all)) return "Write Hindi in English letters, not in Hindi script";
  const script = SCRIPT[language];
  if (script && texts.some((t) => !script.test(t))) return "The text is not in the language asked for";
  if (texts.some((t) => earlier.some((e) => norm(e) === norm(t)))) return "This copies an earlier post: write it anew";
  if (platforms.includes("x") && d.titles.some((t) => xLength(`${t}\n${d.text.x}`) > X_LIMIT)) return `The X text with the title is over ${X_LIMIT} characters`;
  return null;
}

/** The last resort for X: cut at a word so the title line and the text fit every title. */
export function fitX(d: Draft): Draft {
  let words = d.text.x.split(/(?<=\s)/);
  const longest = d.titles.reduce((a, b) => (xLength(b) > xLength(a) ? b : a));
  while (words.length && xLength(`${longest}\n${words.join("").trim()}…`) > X_LIMIT) words = words.slice(0, -1);
  const cut = words.join("").trim();
  return cut === d.text.x.trim() ? d : { ...d, text: { ...d.text, x: cut ? `${cut}…` : "" } };
}

export function draftPrompt(set: IdeaSet, kind: PostKind, platforms: PostPlatform[], language: string, tone: string[], again: string | null, about = ""): string {
  return `Write ${WHAT[kind]} for a teacher, in ${language}. Tone: ${tone.join(", ") || "friendly, simple"}. ${about ? `${about} ` : ""}Its angle: "${set.angles?.[kind] ?? ""}".
Give 3 clearly different titles (at most ${TITLE_MAX} characters each; the first is the best) and a different text for each platform. Leave the other platforms' text empty.
${platforms.map((p) => HOW[p]).join("\n")}
${paged(kind) ? `Also write "pages": the 4 pages after the title page: 3 steps and a last page with the thing to remember. Each has a short title and at most two short sentences.${kind === "pdf" ? " Make it a checklist worth saving." : ""}\n` : ""}Claim nothing the points and sources do not support.${again ? `\nYour last try was refused: ${again}.` : ""}
<idea>\n${set.idea}\n</idea>
<points>\n${set.points.map((p) => p.text).join("\n")}\n</points>
${sourcesBlock(set.sources)}`;
}

export interface DraftsCtx {
  ai: typeof ask;
  store: PostStore;
  userId: string;
  limits: Limits;
  month: string;
  now: () => Date;
  language: { code: string; name: string };
  tone: string[];
  /** E58: topics and audience (planjob aboutBrand). */
  about?: string;
}

export const draftsWork =
  (c: DraftsCtx): JobWork =>
  async (set, step) => {
    const posts = (await c.store.list<AppPost>(c.userId, "posts")).filter((p) => !p.deletedAt);
    const mine = posts.filter((p) => p.setId === set.id);
    const earlier = posts.filter((p) => p.setId !== set.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20).flatMap((p) => Object.values(p.text));
    const kinds: PostKind[] = set.mode === "video" ? ["video"] : set.kinds;
    // The video's post is made when the user says yes; it only needs its words.
    const todo = kinds.filter((k) => (k === "video" ? mine.some((p) => p.kind === "video" && !Object.values(p.text).some(Boolean)) : !mine.some((p) => p.kind === k)));
    await step(1);
    for (const kind of todo) {
      const old = kind === "video" ? mine.find((p) => p.kind === "video")! : null;
      const platforms = old ? old.platforms : set.mode === "one" ? set.platforms : KIND_RULES[kind].ticked;
      const key = `${set.id}:${kind}`;
      if (!old) await claim(c.store, c.userId, c.limits, c.month, c.now(), { posts: [key] });
      try {
        let draft: Draft | null = null;
        let again: string | null = null;
        let usd = 0;
        for (let tries = 0; tries < 2 && (!draft || again); tries++) {
          const r: { data: Draft; usage: { usd: number } } = await c.ai(draftPrompt(set, kind, platforms, c.language.name, c.tone, again, c.about), paged(kind) ? pagedSchema : draftSchema, { label: "writing your drafts" });
          draft = r.data;
          usd += r.usage.usd;
          again = draftProblem(draft, platforms, c.language.code, earlier);
        }
        draft = fitX(draft!);
        const left = draftProblem(draft, platforms, c.language.code, earlier);
        if (left) throw new Error(`draft refused: ${left}`);
        const text = Object.fromEntries(platforms.map((p) => [p, draft!.text[p].trim()]));
        // #192: a tall video is a Short, and its YouTube description says so first.
        if (kind === "video" && text.youtube && set.videoShape !== "desktop" && !/#shorts\b/i.test(text.youtube)) text.youtube = `#Shorts ${text.youtube}`.slice(0, 5000);
        const words = { title: draft.titles[0]!, titleOptions: draft.titles, text };
        const pages = draft.pages ? { pages: draft.pages } : {};
        if (old) {
          await c.store.put<AppPost>(c.userId, "posts", { ...old, ...words, costUsd: (old.costUsd ?? 0) + usd, version: old.version + 1, updatedAt: c.now().toISOString() }, old.version);
        } else {
          const post = newPost(postCreateSchema.parse({ kind, setId: set.id, platforms, ...words, day: set.day }), c.now());
          await c.store.put<AppPost>(c.userId, "posts", { ...post, ...pages, costUsd: usd, version: 1 }, 0);
        }
      } catch (e) {
        if (!old) await release(c.store, c.userId, c.month, c.now(), { posts: [key] });
        throw e;
      }
    }
    await step(3);
    return {};
  };

/** S51.6 (#199): one draft written anew, as the words to put on it. The caller keeps the old ones in its history. */
export async function rewrite(ai: typeof ask, set: IdeaSet, post: AppPost, language: string, tone: string[], about = "") {
  const platforms = post.platforms.length ? post.platforms : KIND_RULES[post.kind].ticked;
  const { data } = await ai(`${draftPrompt(set, post.kind, platforms, language, tone, "", about)}\nThe user asked for a new version: say it differently from this one.\n<old>\n${post.title}\n${Object.values(post.text).join("\n")}\n</old>`, paged(post.kind) ? pagedSchema : draftSchema, { label: "writing your drafts" });
  const draft = fitX(data as Draft);
  const text = Object.fromEntries(platforms.map((p) => [p, draft.text[p].trim()]));
  return { change: { title: draft.titles[0]!, titleOptions: draft.titles, text, ...(draft.pages ? { pages: draft.pages } : {}) } };
}

const chatSchema = z.strictObject({
  say: z.string().min(1).max(300),
  title: z.string().max(200).nullable(),
  text: z.strictObject({ youtube: z.string().max(5000), linkedin: z.string().max(3000), instagram: z.string().max(2200), x: z.string().max(280) }).nullable(),
  pages: z.array(z.strictObject({ title: z.string().max(100), body: z.string().max(300) })).length(4).nullable(),
});

/** S51.7 (#200): one change asked for in words. Only the draft's words can change: never approval, a time or a post. */
export async function chat(ai: typeof ask, post: AppPost, message: string) {
  const now = { title: post.title, text: post.text, pages: post.pages ?? null };
  const { data } = await ai(
    `You change one social media draft (a ${post.kind}) as the user asks, in any language they write in. Return only what changes (null for a part that stays): "title", "text" (all four platforms, only if any of them changes), "pages" (all 4, only for a draft that has pages). "say" is one line in the user's language that says what changed and what did not, starting with "Done." when something changed. You cannot change the video itself, pictures, theme or captions, approve, schedule or post: say so honestly and change nothing for that. Claim nothing the draft does not already say.
<draft>\n${JSON.stringify(now)}\n</draft>
<request>\n${message}\n</request>`,
    chatSchema,
    { label: "changing your draft" },
  );
  const r = data as z.infer<typeof chatSchema>;
  const text = r.text && Object.fromEntries(post.platforms.map((p) => [p, r.text![p].trim()]));
  return { say: r.say, change: { ...(r.title?.trim() ? { title: r.title.trim() } : {}), ...(text ? { text: { ...post.text, ...text } } : {}), ...(r.pages && post.pages ? { pages: r.pages } : {}) } };
}
