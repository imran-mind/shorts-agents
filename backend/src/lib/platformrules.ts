// E45 S45.6 (#160): the one file of what each platform accepts. Check, Time and publishing read it (the app through
// GET /api/app/rules). Limits change: they were looked up on 2026-12-26 (search results; the pages themselves weren't
// opened), so read them again before publishing is built (E54).
//   X characters:  https://docs.x.com/fundamentals/counting-characters  (280 weighted; a link 23; an emoji 2)
//   X pictures:    4 a post, no PDF (from the story; not confirmed online that day)
//   Instagram:     https://developers.facebook.com/docs/instagram-platform/content-publishing/  (carousel up to 10)
//   LinkedIn:      https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/multiimage-post-api
//                  and …/documents-api  (2–20 pictures; PDF up to 100 MB, 300 pages; counts from secondary sources)
import type { AppPost, KindRule, PlatformRules, PostKind, PostPlatform } from "../api/types.ts";

export const CHECKED = "2026-12-26";
export const X_LIMIT = 280;
export const X_PICTURES = 4;
export const INSTAGRAM_PICTURES = 10;
export const LINKEDIN_PICTURES = { min: 2, max: 20 } as const;

const ALL: PostPlatform[] = ["youtube", "instagram", "linkedin", "x"];
const NO_YT: PostPlatform[] = ["linkedin", "instagram", "x"];
const FIT_X = "X allows 4 pictures in one post, so we make it fit in 4.";

const video: KindRule = { platforms: ALL, ticked: ["youtube", "instagram"], notes: {} };
const other = (notes: KindRule["notes"] = {}): KindRule => ({ platforms: NO_YT, ticked: NO_YT, notes });
export const KIND_RULES: Record<PostKind, KindRule> = {
  video,
  short: { platforms: ALL, ticked: NO_YT, notes: {} },
  text: other({ instagram: "Instagram needs a picture, so we put your first line on one." }),
  image: other(),
  carousel: other({ x: FIT_X }),
  pdf: other({ instagram: "Instagram has no PDF, so we post it as a carousel.", x: FIT_X }),
};

export const rules = (): PlatformRules => ({ checked: CHECKED, kinds: KIND_RULES, xLimit: X_LIMIT });

// X's weighted count: these ranges count 1, everything else 2; a link counts 23; an emoji (however built) 2.
const LIGHT: [number, number][] = [[0, 4351], [8192, 8205], [8208, 8223], [8242, 8247]];
const URL_RE = /https?:\/\/[^\s]+/g;
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;
export function xLength(text: string): number {
  const links = text.match(URL_RE)?.length ?? 0;
  let n = links * 23;
  for (const { segment } of new Intl.Segmenter().segment(text.normalize("NFC").replace(URL_RE, ""))) {
    if (EMOJI.test(segment) && !/^[0-9#*©®™]$/.test(segment)) n += 2;
    else for (const ch of segment) n += LIGHT.some(([a, b]) => ch.codePointAt(0)! >= a && ch.codePointAt(0)! <= b) ? 1 : 2;
  }
  return n;
}

/** What X gets: the title line, then the words. */
export const xText = (post: Pick<AppPost, "title" | "text">): string => [post.title, post.text.x ?? ""].filter(Boolean).join("\n");

/** The pages a platform with a smaller limit gets: the first half and the last half ([1..5] on X → 1, 2, 4, 5). */
export function fitPages<T>(pages: T[], max: number): T[] {
  if (pages.length <= max) return pages;
  const tail = Math.floor(max / 2);
  return [...pages.slice(0, max - tail), ...pages.slice(pages.length - tail)];
}

/** Why the post can't be kept at all: a platform its kind doesn't go to. */
export function wrongPlatform(post: Pick<AppPost, "kind" | "platforms">): string | null {
  const bad = post.platforms.find((p) => !KIND_RULES[post.kind].platforms.includes(p));
  return bad ? `A ${post.kind} post can't go to ${bad}` : null;
}

/** Why the post can't be approved or scheduled yet; null when every platform takes it (converted where needed). */
export function ruleProblem(post: Pick<AppPost, "kind" | "platforms" | "title" | "text" | "media">): string | null {
  const wrong = wrongPlatform(post);
  if (wrong) return wrong;
  if (!post.platforms.length) return "Pick at least one platform";
  if (post.platforms.includes("x") && xLength(xText(post)) > X_LIMIT) return `The X text is over ${X_LIMIT} characters`;
  // Pictures and pages are drawn from the words (lib/cards.ts), so only a video needs its file first.
  if (post.kind === "video" && !post.media.length) return "The video is not ready yet";
  if (post.kind === "carousel" && post.media.length && post.platforms.includes("linkedin")) {
    const n = post.media.length;
    if (n < LINKEDIN_PICTURES.min || n > LINKEDIN_PICTURES.max) return `LinkedIn takes ${LINKEDIN_PICTURES.min} to ${LINKEDIN_PICTURES.max} pictures`;
  }
  return null;
}
