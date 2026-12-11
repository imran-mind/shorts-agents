// E34 (issue #46): the download pack panel's helpers: live counters against each platform's limits, what Copy puts on
// the clipboard, the file line, the recommended frame per platform and the manual upload steps. Pure.
import type { DownloadInfo, MetaField, PlatformMetadata, UploadPlatform, VideoLayoutId } from "@contract";

export const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;
/** YouTube's count for tags: each tag, +2 quotes when it has a space, and the commas between. */
export const tagsLength = (tags: readonly string[]) => tags.reduce((n, t) => n + t.length + (/\s/.test(t) ? 2 : 0), 0) + Math.max(0, tags.length - 1);

/** Tags typed as "a, b, c" → the list; hashtags typed as "#a #b" (or with commas) → the list. */
export const parseTags = (s: string) => s.split(",").map((t) => t.trim()).filter(Boolean);
export const parseHashtags = (s: string) =>
  s.split(/[\s,]+/).map((t) => t.replace(/^#*/, "")).filter(Boolean).map((t) => `#${t}`);

/** What Copy puts on the clipboard: tags comma-separated (YouTube's format), hashtags space-separated with #. */
export function copyText(m: PlatformMetadata, field: MetaField): string {
  switch (field) {
    case "title": return m.youtube.title;
    case "description": return m.youtube.description;
    case "tags": return m.youtube.tags.join(", ");
    case "caption": return m.instagram.caption;
    case "hashtags": return m.instagram.hashtags.join(" ");
  }
}

export interface Counter {
  text: string;
  over: boolean;
}
/** The live counter under a field: "42 / 100 characters", in bytes for YouTube's description. */
export function counter(m: PlatformMetadata, field: MetaField, limits: DownloadInfo["limits"]): Counter {
  const c = (n: number, max: number, unit: string) => ({ text: `${n.toLocaleString("en-US")} / ${max.toLocaleString("en-US")} ${unit}`, over: n > max });
  switch (field) {
    case "title": return c(m.youtube.title.length, limits.youtube.title, "characters");
    case "description": return c(utf8Bytes(m.youtube.description), limits.youtube.descriptionBytes, "bytes");
    case "tags": return c(tagsLength(m.youtube.tags), limits.youtube.tagsChars, "characters");
    case "caption": return c(m.instagram.caption.length, limits.instagram.caption, "characters");
    case "hashtags": return c(m.instagram.hashtags.length, limits.instagram.hashtags, "hashtags");
  }
}
export const anyOver = (m: PlatformMetadata, limits: DownloadInfo["limits"]) =>
  (["title", "description", "tags", "caption", "hashtags"] as const).some((f) => counter(m, f, limits).over);

/** "1080×1920 · 41 s · 12.4 MB". */
export function fileLine(i: Pick<DownloadInfo, "width" | "height" | "seconds" | "sizeBytes">): string {
  const parts = [`${i.width}×${i.height}`];
  if (i.seconds) parts.push(`${Math.round(i.seconds)} s`);
  if (i.sizeBytes !== null) parts.push(i.sizeBytes >= 1e6 ? `${(i.sizeBytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(i.sizeBytes / 1e3))} KB`);
  return parts.join(" · ");
}

/** Which frame suits each platform, for this video's layout. */
export function recommended(layout: VideoLayoutId, p: UploadPlatform): string {
  if (p === "instagram")
    return layout === "reel" ? "9:16 is the right frame for Instagram Reels." : "Reels are 9:16: this 16:9 video shows with bars. Use \"Make it 9:16\" for a Reel.";
  return layout === "reel" ? "9:16 under 3 minutes posts as a YouTube Short." : "16:9 works best on YouTube's main feed (a regular video, not a Short).";
}

/** How to upload by hand, step by step. */
export const GUIDE: Record<UploadPlatform, string[]> = {
  youtube: [
    "Open YouTube Studio (studio.youtube.com) or the YouTube app and choose Create → Upload video.",
    "Pick the downloaded MP4.",
    "Paste the title and description; add the tags under Show more → Tags.",
    "Upload the thumbnail under Thumbnail (Shorts pick their cover in the app).",
    "Answer \"Altered or synthetic content\" as the note above says, then choose who can see it and publish or schedule.",
  ],
  instagram: [
    "Save the video to your phone (Share → Save video, or the downloaded file).",
    "In Instagram tap + → Reel and pick the video.",
    "Paste the caption, then the hashtags at the end of it.",
    "Pick the cover (the thumbnail or a frame), then Share.",
    "If it uses AI as the note above says, turn on the AI label under Advanced settings.",
  ],
};

export const FIELD_LABEL: Record<MetaField, string> = { title: "Title", description: "Description", tags: "Tags", caption: "Caption", hashtags: "Hashtags" };
export const PLATFORM_FIELDS: Record<UploadPlatform, MetaField[]> = { youtube: ["title", "description", "tags"], instagram: ["caption", "hashtags"] };
