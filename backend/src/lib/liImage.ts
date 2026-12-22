// E36 (S36.11, issue #63): the picture for an Image + text post. The AI draws it from the post's image brief
// (Gemini image model over plain fetch, the key the site already has), or the user uploads their own photo.
// Files live in the user's data folder: linkedin/images/<postId>-v<n>.<ext>, served only to their owner.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LinkedInPost, LinkedInProfile } from "../api/types.ts";
import { GEMINI_URL } from "./gemini.ts";
import { withCost } from "./linkedin.ts";

export const IMAGE_MODEL_DEFAULT = "gemini-3.1-flash-image";
/** Listed price of one picture from the default model (about $0.039); added to the post's cost. */
export const IMAGE_USD = 0.039;
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export interface Drawn {
  data: Buffer;
  mime: string;
  usd: number;
  /** E44: the image model, for the post's cost lines. */
  model?: string;
}
/** Draws one picture for a prompt; null when no image key is set. Replaced by a fake in tests. */
export type Draw = (prompt: string) => Promise<Drawn>;

/** The image prompt: the brief, the post's topic, and LinkedIn's look (square, clean, readable text, no logos). */
export function imagePrompt(brief: string, post: Pick<LinkedInPost, "about">, profile?: Pick<LinkedInProfile, "voice"> | null): string {
  return [
    `A square 1:1 image for a professional LinkedIn post about: ${post.about}.`,
    `What it shows: ${brief}`,
    "Style: clean, modern and professional; plenty of white space; high contrast; flat or photographic as the brief suggests.",
    "Any text in the image is short, spelled exactly, large and easy to read on a phone.",
    profile?.voice.language === "hi" ? "Text in the image may be in Hindi (Devanagari) when the brief asks for it." : "Text in the image is in English.",
    "No logos or trademarks, no real people's faces, no watermarks, no borders.",
  ].join("\n");
}

/** The site's image model over the Gemini API (`generateContent` with an IMAGE response). */
export function geminiDraw(key: string, model = IMAGE_MODEL_DEFAULT, f: typeof fetch = fetch): Draw {
  return async (prompt) => {
    const r = await f(`${GEMINI_URL}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1" } },
      }),
      signal: AbortSignal.timeout(120_000),
    });
    const body = (await r.json().catch(() => ({}))) as {
      error?: { message?: string };
      candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] }; finishReason?: string }[];
    };
    if (!r.ok) throw new Error(`The image AI said ${r.status}: ${body.error?.message?.split("\n")[0] ?? "no answer"}`);
    const part = body.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (!part?.inlineData?.data) throw new Error(`The image AI drew nothing (${body.candidates?.[0]?.finishReason ?? "no reason given"}): try changing the picture idea`);
    return { data: Buffer.from(part.inlineData.data, "base64"), mime: part.inlineData.mimeType ?? "image/png", usd: IMAGE_USD, model };
  };
}

/** The draw function for a user's keys (theirs, else the site's), or null with no Gemini key. */
export function drawFor(env: NodeJS.ProcessEnv, site: NodeJS.ProcessEnv = process.env): Draw | null {
  const key = env.GEMINI_API_KEY || site.GEMINI_API_KEY;
  return key ? geminiDraw(key, site.LI_IMAGE_MODEL || IMAGE_MODEL_DEFAULT) : null;
}

/** What a file is from its first bytes (PNG, JPEG, WebP); null for anything else. */
export function sniffImage(head: Buffer): string | null {
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

const dirOf = (dataDir: string) => join(dataDir, "linkedin", "images");

/** Saves a picture for a post's version; returns the file name kept on the version. */
export function saveImage(dataDir: string, postId: string, n: number, data: Buffer, mime: string): string {
  const ext = EXT[mime];
  if (!ext || sniffImage(data) !== mime) throw new Error("That isn't a PNG, JPEG or WebP image");
  mkdirSync(dirOf(dataDir), { recursive: true, mode: 0o700 });
  const name = `${postId}-v${n}-${Date.now().toString(36)}.${ext}`;
  writeFileSync(join(dirOf(dataDir), name), data, { mode: 0o600 });
  return name;
}

/** The saved picture (only names this module made), or null. */
export function readImage(dataDir: string, name: string): { data: Buffer; mime: string } | null {
  const m = /^[0-9a-f]{16}-v\d{1,3}-[0-9a-z]{1,12}\.(png|jpg|webp)$/.exec(name);
  if (!m) return null;
  const file = join(dirOf(dataDir), name);
  if (!existsSync(file)) return null;
  return { data: readFileSync(file), mime: m[1] === "png" ? "image/png" : m[1] === "jpg" ? "image/jpeg" : "image/webp" };
}

const withoutError = <T extends { imageError?: string }>(v: T): T => {
  const { imageError: _gone, ...rest } = v;
  return rest as T;
};

/** Does this post type carry a picture? */
export const wantsImage = (type: LinkedInPost["type"]) => type === "image" || type === "image-only" || type === "multi-image";

/**
 * S36.11: draws the current version's picture when the post wants one and has a brief, and keeps it on the version.
 * A failure never loses the draft: the post comes back without a picture and with the reason in `imageError`.
 */
export async function withImage(post: LinkedInPost, draw: Draw | null, dataDir: string, profile?: LinkedInProfile | null): Promise<LinkedInPost> {
  const i = post.current;
  const v = post.versions[i];
  if (!draw || !v || !wantsImage(post.type) || !v.imageBrief?.trim()) return post;
  try {
    const d = await draw(imagePrompt(v.imageBrief, post, profile));
    const image = saveImage(dataDir, post.id, v.n, d.data, d.mime);
    const versions = post.versions.map((x, k) => (k === i ? { ...withoutError(x), image, imageBy: "ai" as const } : x));
    return withCost({ ...post, versions }, { step: "image", what: "Picture", usd: d.usd, at: new Date().toISOString(), ...(d.model ? { model: d.model } : {}) });
  } catch (e) {
    const versions = post.versions.map((x, k) => (k === i ? { ...x, imageError: e instanceof Error ? e.message.split("\n")[0]!.slice(0, 200) : String(e) } : x));
    return { ...post, versions };
  }
}

/**
 * After a refine or an edit made a new current version: keeps the last picture when the brief didn't change or the
 * picture is the user's own photo; otherwise draws one for the new brief.
 */
export async function carryImage(before: LinkedInPost, after: LinkedInPost, draw: Draw | null, dataDir: string, profile?: LinkedInProfile | null): Promise<LinkedInPost> {
  const was = before.versions[before.current];
  const now = after.versions[after.current];
  if (!now || now === was || !wantsImage(after.type)) return after;
  if (was?.image && (was.imageBy === "upload" || (was.imageBrief ?? "") === (now.imageBrief ?? ""))) {
    const versions = after.versions.map((x, k) => (k === after.current ? { ...x, image: was.image, imageBy: was.imageBy ?? ("ai" as const) } : x));
    return { ...after, versions };
  }
  return withImage(after, draw, dataDir, profile);
}

/** S36.11: the user's own photo on the current version (an approved post goes back to review). */
export function withPhoto(post: LinkedInPost, dataDir: string, data: Buffer, now: Date): LinkedInPost {
  const mime = sniffImage(data);
  if (!mime) throw Object.assign(new Error("Upload a PNG, JPEG or WebP photo"), { status: 400 });
  const v = post.versions[post.current];
  if (!v) throw Object.assign(new Error("It isn't drafted yet"), { status: 409 });
  const image = saveImage(dataDir, post.id, v.n, data, mime);
  const at = now.toISOString();
  const versions = post.versions.map((x, k) => (k === post.current ? { ...withoutError(x), image, imageBy: "upload" as const } : x));
  return { ...post, versions, ...(post.status === "approved" ? { status: "review" as const, approvedAt: null } : {}), updatedAt: at };
}
