// E34 (issue #46): the manual-upload download pack. A finished video's file, its cover and platform-ready text for
// YouTube and Instagram, for creators who upload by hand. Pure helpers: the platform limits, the text made from the
// video's own metadata (no AI needed when the cover step wrote it), file names, short-lived signed links (bound to
// the user), metadata.txt / metadata.json and a streaming ZIP writer (stored, not compressed: an MP4 doesn't shrink).
import { createHmac, timingSafeEqual } from "node:crypto";
import { crc32 } from "node:zlib";
import type { Writable } from "node:stream";

// ---------- Platform limits ----------
// YouTube (Data API videos resource, support.google.com/youtube/answer/57404): title ≤ 100 characters, no < or >;
// description ≤ 5,000 bytes (Devanagari letters are 3 bytes in UTF-8), no < or >; tags ≤ 500 characters in all (a tag
// with a space counts its quotes, and commas between tags count). Instagram: caption ≤ 2,200 characters; hashtags: the
// app allows at most 5 per post and Reel since December 2025 (older guides say 30), so 5 is enforced.
export const LIMITS = {
  youtube: { title: 100, descriptionBytes: 5000, tagsChars: 500 },
  instagram: { caption: 2200, hashtags: 5 },
} as const;

export type Platform = "youtube" | "instagram";
export type MetaField = "title" | "description" | "tags" | "caption" | "hashtags";
export const FIELDS: Record<MetaField, Platform> = { title: "youtube", description: "youtube", tags: "youtube", caption: "instagram", hashtags: "instagram" };

export interface PlatformMeta {
  youtube: { title: string; description: string; tags: string[] };
  instagram: { caption: string; hashtags: string[] };
}

export const utf8Bytes = (s: string) => Buffer.byteLength(s, "utf8");
/** YouTube's count for the tags: each tag, +2 for quotes when it has a space, plus a comma between tags. */
export const tagsLength = (tags: readonly string[]) => tags.reduce((n, t) => n + t.length + (/\s/.test(t) ? 2 : 0), 0) + Math.max(0, tags.length - 1);

/** Every limit the text breaks, as plain sentences; [] when it fits. */
export function metaProblems(m: PlatformMeta): string[] {
  const p: string[] = [];
  const y = m.youtube;
  if (!y.title.trim()) p.push("The YouTube title is empty");
  if (y.title.length > LIMITS.youtube.title) p.push(`The YouTube title has ${y.title.length} characters: YouTube allows ${LIMITS.youtube.title}`);
  if (/[<>]/.test(y.title + y.description)) p.push("YouTube doesn't allow < or > in the title or description");
  if (utf8Bytes(y.description) > LIMITS.youtube.descriptionBytes) p.push(`The YouTube description is ${utf8Bytes(y.description)} bytes: YouTube allows ${LIMITS.youtube.descriptionBytes}`);
  if (tagsLength(y.tags) > LIMITS.youtube.tagsChars) p.push(`The YouTube tags are ${tagsLength(y.tags)} characters together: YouTube allows ${LIMITS.youtube.tagsChars}`);
  if (m.instagram.caption.length > LIMITS.instagram.caption) p.push(`The Instagram caption has ${m.instagram.caption.length} characters: Instagram allows ${LIMITS.instagram.caption}`);
  if (m.instagram.hashtags.length > LIMITS.instagram.hashtags) p.push(`${m.instagram.hashtags.length} Instagram hashtags: Instagram allows ${LIMITS.instagram.hashtags}`);
  return p;
}

/** "#Tag" → "#tag"-style cleanup: one leading #, letters/digits/underscore only; empties dropped; no duplicates. */
export function cleanHashtags(tags: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of tags) {
    const h = `#${t.replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, "")}`;
    if (h.length > 1 && !out.some((o) => o.toLowerCase() === h.toLowerCase())) out.push(h);
  }
  return out;
}
/** Tags without # or commas, trimmed, no duplicates. */
export const cleanTags = (tags: readonly string[]) => [...new Set(tags.map((t) => t.replace(/^#/, "").replace(/[,<>]/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean))];

/** Cuts text to at most `max` UTF-8 bytes on a character boundary. */
export function cutBytes(s: string, max: number): string {
  if (utf8Bytes(s) <= max) return s;
  let out = "";
  for (const ch of s) {
    if (utf8Bytes(out + ch) > max) break;
    out += ch;
  }
  return out;
}

export type MetaLanguage = "english" | "hinglish" | "hindi";
const CTA: Record<MetaLanguage, string> = {
  english: "Save this for later and follow for more.",
  hinglish: "Save kar lo aur aise aur videos ke liye follow karo.",
  hindi: "इसे सेव करें और ऐसे और वीडियो के लिए फ़ॉलो करें।",
};

/** The video's language for its text: Hindi when it is written in Devanagari. */
export const metaLanguage = (text: string, pinned: "english" | "hinglish"): MetaLanguage => (/[ऀ-ॿ]/.test(text) ? "hindi" : pinned);

/** The video's own metadata (from the cover step) as the cover wrote it. */
export interface DraftMeta {
  title: string;
  description: string;
  hashtags: string[];
  tags: string[];
}

/**
 * YouTube and Instagram text from the video's own metadata, without an AI call: YouTube gets the title, the
 * description with the hashtags at the end, and the tags; Instagram a caption (the hook line, the first paragraph of
 * the description, a call to action in the video's language) and up to 5 hashtags (never #shorts).
 */
export function fromDraft(meta: DraftMeta, hook: string, language: MetaLanguage, short: boolean): PlatformMeta {
  const hashtags = cleanHashtags(meta.hashtags);
  const ytTags = short ? hashtags : hashtags.filter((h) => !/^#shorts?$/i.test(h));
  const body = meta.description.trim();
  const description = cutBytes(ytTags.length && !ytTags.every((h) => body.includes(h)) ? `${body}\n\n${ytTags.join(" ")}` : body, LIMITS.youtube.descriptionBytes);
  const first = body.split(/\n\s*\n/)[0]?.split("\n").filter((l) => !/https?:\/\//.test(l)).join(" ").trim() ?? "";
  const igTags = hashtags.filter((h) => !/^#shorts?$/i.test(h)).slice(0, LIMITS.instagram.hashtags);
  const caption = [hook.trim(), first && first !== hook.trim() ? first : "", CTA[language]].filter(Boolean).join("\n\n");
  let tags = cleanTags(meta.tags);
  while (tagsLength(tags) > LIMITS.youtube.tagsChars) tags = tags.slice(0, -1);
  return {
    youtube: { title: meta.title.trim().slice(0, LIMITS.youtube.title), description, tags },
    instagram: { caption: caption.slice(0, LIMITS.instagram.caption), hashtags: igTags },
  };
}

/** The AI's answer kept within the limits (it is asked to, and code makes sure). */
export function fitMeta(m: PlatformMeta): PlatformMeta {
  let tags = cleanTags(m.youtube.tags);
  while (tagsLength(tags) > LIMITS.youtube.tagsChars) tags = tags.slice(0, -1);
  return {
    youtube: { title: m.youtube.title.replace(/[<>]/g, "").trim().slice(0, LIMITS.youtube.title), description: cutBytes(m.youtube.description.replace(/[<>]/g, "").trim(), LIMITS.youtube.descriptionBytes), tags },
    instagram: { caption: m.instagram.caption.trim().slice(0, LIMITS.instagram.caption), hashtags: cleanHashtags(m.instagram.hashtags).filter((h) => !/^#shorts?$/i.test(h)).slice(0, LIMITS.instagram.hashtags) },
  };
}

/**
 * The Instagram caption as posted (#127): the caption, then the hashtags, within Instagram's 2,200 characters (the
 * hashtags are kept whole; the caption gives way). One place, so the download pack and the publish send the same text.
 */
export function instagramCaption(ig: PlatformMeta["instagram"]): string {
  const tags = ig.hashtags.join(" ");
  const room = LIMITS.instagram.caption - (tags ? tags.length + 2 : 0);
  const body = ig.caption.trim().slice(0, Math.max(0, room)).trim();
  return [body, tags].filter(Boolean).join("\n\n");
}

/** One field taken from `from` into `into`. */
export function withField(into: PlatformMeta, from: PlatformMeta, field: MetaField): PlatformMeta {
  const out: PlatformMeta = { youtube: { ...into.youtube }, instagram: { ...into.instagram } };
  if (field === "title" || field === "description" || field === "tags") (out.youtube as Record<string, unknown>)[field] = from.youtube[field];
  else (out.instagram as Record<string, unknown>)[field] = from.instagram[field];
  return out;
}

/** An edit from the browser, checked: strings and string lists only, cleaned, within the limits. */
export function parseEdit(body: unknown, current: PlatformMeta): { meta: PlatformMeta } | { error: string } {
  const b = (body ?? {}) as { youtube?: Record<string, unknown>; instagram?: Record<string, unknown> };
  const str = (v: unknown, d: string) => (v === undefined ? d : typeof v === "string" ? v : null);
  const list = (v: unknown, d: string[]) => (v === undefined ? d : Array.isArray(v) && v.length <= 60 && v.every((x) => typeof x === "string" && x.length <= 120) ? (v as string[]) : null);
  const y = b.youtube ?? {};
  const i = b.instagram ?? {};
  const title = str(y.title, current.youtube.title);
  const description = str(y.description, current.youtube.description);
  const tags = list(y.tags, current.youtube.tags);
  const caption = str(i.caption, current.instagram.caption);
  const hashtags = list(i.hashtags, current.instagram.hashtags);
  if (title === null || description === null || caption === null || tags === null || hashtags === null) return { error: "Send text for the title, description and caption, and lists of words for tags and hashtags" };
  const meta: PlatformMeta = { youtube: { title: title.trim(), description: description.trim(), tags: cleanTags(tags) }, instagram: { caption: caption.trim(), hashtags: cleanHashtags(hashtags) } };
  const problems = metaProblems(meta);
  return problems.length ? { error: problems.join(". ") } : { meta };
}

// ---------- Files ----------

/** A file name from the title: ASCII letters, digits, hyphens and underscores; a Hindi-only title → video_<date>. */
export function fileSlug(title: string, date: string): string {
  const ascii = title.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  return ascii.length >= 3 ? ascii : `video_${date.slice(0, 10)}`;
}
export const ratioName = (layout: string) => (layout === "desktop" ? "16x9" : "9x16");
export function fileNameFor(kind: "video" | "cover" | "zip", title: string, date: string, layout: string, coverExt = ".jpg"): string {
  const base = `${fileSlug(title, date)}_${ratioName(layout)}`;
  return kind === "video" ? `${base}.mp4` : kind === "cover" ? `${base}_thumbnail${coverExt}` : `${base}_upload-pack.zip`;
}

/** Content-Disposition for a download: an ASCII name and the UTF-8 one. */
export const attachment = (name: string) => `attachment; filename="${name.replace(/[^A-Za-z0-9._-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`;

// ---------- Signed links ----------

export type DownloadKind = "video" | "cover" | "zip";
export interface LinkClaims {
  /** The user it was made for: any other user's session is refused. */
  u: string;
  r: string;
  k: DownloadKind;
  /** The platform tab it was asked from (for the events). */
  p: Platform;
  /** Expires (ms since epoch). */
  e: number;
}
export const LINK_TTL_MS = 10 * 60_000;

export function signLink(claims: LinkClaims, key: Buffer): string {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${body}.${createHmac("sha256", key).update(body).digest("base64url")}`;
}

/** The claims of a link this server signed that hasn't expired; null otherwise. */
export function readLink(token: string, key: Buffer, now: number): LinkClaims | null {
  const [body, sig] = token.split(".");
  if (!body || !sig || token.length > 600) return null;
  const want = Buffer.from(createHmac("sha256", key).update(body).digest("base64url"));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as LinkClaims;
    if (typeof c.u !== "string" || typeof c.r !== "string" || !["video", "cover", "zip"].includes(c.k) || typeof c.e !== "number" || c.e < now) return null;
    return c;
  } catch {
    return null;
  }
}

// ---------- metadata.txt / metadata.json ----------

export interface PackInfo {
  title: string;
  episode: string;
  layout: string;
  seconds: number | null;
  disclosure: { required: boolean; reasons: string[] };
}

export const DISCLOSURE_NOTE = "When uploading to YouTube, select 'Yes' for altered or synthetic content.";

/** metadata.txt: UTF-8 with a BOM (so Windows Notepad shows Hindi right), YouTube and Instagram sections. */
export function metadataText(m: PlatformMeta, info: PackInfo): string {
  const lines: string[] = [];
  if (info.disclosure.required) lines.push(`AI DISCLOSURE: ${DISCLOSURE_NOTE}`, `Why: ${info.disclosure.reasons.join("; ")}.`, "");
  lines.push(`${info.title} (${info.episode}, ${info.layout === "desktop" ? "16:9" : "9:16"}${info.seconds ? `, ${Math.round(info.seconds)} s` : ""})`, "");
  lines.push("==================== YOUTUBE ====================", "", "TITLE", m.youtube.title, "", "DESCRIPTION", m.youtube.description, "", "TAGS (comma-separated)", m.youtube.tags.join(", "), "");
  lines.push("==================== INSTAGRAM ====================", "", "CAPTION", m.instagram.caption, "", "HASHTAGS", m.instagram.hashtags.join(" "), "");
  return `﻿${lines.join("\r\n")}`;
}

export const metadataJson = (m: PlatformMeta, info: PackInfo) => JSON.stringify({ ...info, ...m, limits: LIMITS }, null, 2);

// ---------- A streaming ZIP (stored entries, data descriptors) ----------

export interface ZipEntry {
  name: string;
  /** The file's bytes, in chunks (a stream or one buffer). */
  data: AsyncIterable<Uint8Array> | Uint8Array;
}

const u16 = (n: number) => {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
};
const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0);
  return b;
};

/** Writes a ZIP to `out` entry by entry, never holding a whole file in memory. Files up to 4 GB each. */
export async function writeZip(out: Writable, entries: readonly ZipEntry[], now = new Date()): Promise<void> {
  const write = (b: Buffer) =>
    new Promise<void>((done, fail) => {
      if (out.destroyed) return fail(new Error("the download was cancelled"));
      out.write(b, (e) => (e ? fail(e) : done()));
    });
  const time = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
  const date = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const flags = 0x0808; // bit 3: sizes in the data descriptor; bit 11: UTF-8 names
    const local = Buffer.concat([u32(0x04034b50), u16(20), u16(flags), u16(0), u16(time), u16(date), u32(0), u32(0), u32(0), u16(name.length), u16(0), name]);
    await write(local);
    let crc = 0;
    let size = 0;
    const chunks = e.data instanceof Uint8Array ? [e.data] : e.data;
    for await (const c of chunks) {
      const b = Buffer.from(c);
      crc = crc32(b, crc);
      size += b.length;
      await write(b);
    }
    if (size > 0xffffffff) throw new Error(`${e.name} is over 4 GB`);
    await write(Buffer.concat([u32(0x08074b50), u32(crc), u32(size), u32(size)]));
    central.push(Buffer.concat([u32(0x02014b50), u16(20), u16(20), u16(flags), u16(0), u16(time), u16(date), u32(crc), u32(size), u32(size), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name]));
    offset += local.length + size + 16;
  }
  const dir = Buffer.concat(central);
  await write(dir);
  await write(Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(dir.length), u32(offset), u16(0)]));
}
