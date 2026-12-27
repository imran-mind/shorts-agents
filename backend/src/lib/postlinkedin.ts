// E54 S54.4 (#220): a member's post on LinkedIn: text, a picture, 2–20 pictures, a PDF or a video.
// NOT VERIFIED against LinkedIn's own pages (learn.microsoft.com was not reachable on 2026-12-27): the request shapes
// come from search summaries of the Posts, Images, Documents and Videos APIs. Try each kind on a test account first.
import type { AppPost } from "../api/types.ts";
import { beforePublish, ShortProblem } from "./postfail.ts";
import { pdfFromJpegs } from "./pdf.ts";
import type { Sender } from "./poster.ts";

export const LINKEDIN_VERSION = "202610";
const API = "https://api.linkedin.com/rest";
const SIGNED_OUT = "LinkedIn signed you out, so we could not post it.";

export interface LinkedInAccount {
  accountId: string;
  token: string;
  version?: string;
  /** How many pictures this post has, one of them (JPEG), and its video. */
  pictures(post: AppPost): number;
  picture(post: AppPost, n: number): Promise<Buffer>;
  video(post: AppPost): Promise<Buffer>;
}

/** "Little text": these characters must be escaped; a hashtag has its own form. */
export const littleText = (s: string): string =>
  s.replace(/#([\p{L}\p{N}_]+)|[\\|{}@[\]()<>#*_~]/gu, (m, tag: string | undefined) => (tag ? `{hashtag|\\#|${tag.replace(/_/g, "\\_")}}` : `\\${m}`));

export function linkedinSender(open: (userId: string) => Promise<LinkedInAccount | null>, deps: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {}): Sender {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  async function call(a: LinkedInAccount, url: string, init: { method: string; body?: unknown; bytes?: Uint8Array }): Promise<Response> {
    const res = await doFetch(url, {
      method: init.method,
      headers: {
        authorization: `Bearer ${a.token}`,
        "linkedin-version": a.version ?? LINKEDIN_VERSION,
        "x-restli-protocol-version": "2.0.0",
        "content-type": init.bytes ? "application/octet-stream" : "application/json",
      },
      ...(init.bytes ? { body: new Uint8Array(init.bytes) } : init.body ? { body: JSON.stringify(init.body) } : {}),
      signal: AbortSignal.timeout(120_000),
    });
    if (res.ok) return res;
    if (res.status === 401) throw new Error(SIGNED_OUT);
    if (res.status === 429) throw new ShortProblem("LinkedIn has had too many requests. Try again later.");
    const j = (await res.json().catch(() => ({}))) as { message?: string };
    const no = new Error(`LinkedIn did not accept it (${(j.message ?? `HTTP ${res.status}`).slice(0, 160)})`);
    throw Object.assign(no, { transient: res.status >= 500 });
  }
  const start = async <T>(a: LinkedInAccount, what: "images" | "documents" | "videos", more: object = {}): Promise<T> =>
    ((await (await call(a, `${API}/${what}?action=initializeUpload`, { method: "POST", body: { initializeUploadRequest: { owner: `urn:li:person:${a.accountId}`, ...more } } })).json()) as { value: T }).value;

  async function image(a: LinkedInAccount, bytes: Buffer): Promise<string> {
    const v = await start<{ uploadUrl: string; image: string }>(a, "images");
    await call(a, v.uploadUrl, { method: "PUT", bytes });
    return v.image;
  }

  async function video(a: LinkedInAccount, bytes: Buffer): Promise<string> {
    const v = await start<{ video: string; uploadToken: string; uploadInstructions: { uploadUrl: string; firstByte: number; lastByte: number }[] }>(a, "videos", { fileSizeBytes: bytes.length, uploadCaptions: false, uploadThumbnail: false });
    const parts: string[] = [];
    for (const p of v.uploadInstructions) {
      const res = await call(a, p.uploadUrl, { method: "PUT", bytes: bytes.subarray(p.firstByte, p.lastByte + 1) });
      parts.push(res.headers.get("etag") ?? "");
    }
    await call(a, `${API}/videos?action=finalizeUpload`, { method: "POST", body: { finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken ?? "", uploadedPartIds: parts } } });
    for (let i = 0; i < 60; i++) {
      const { status } = (await (await call(a, `${API}/videos/${encodeURIComponent(v.video)}`, { method: "GET" })).json()) as { status?: string };
      if (status === "AVAILABLE") return v.video;
      if (status === "PROCESSING_FAILED") break;
      await sleep(5_000);
    }
    throw new Error("LinkedIn could not get the video ready. Try again later.");
  }

  async function content(a: LinkedInAccount, post: AppPost): Promise<object | undefined> {
    const title = post.title.slice(0, 200) || "Post";
    if (post.kind === "video") return { media: { id: await video(a, await a.video(post)), title } };
    const count = post.kind === "text" || post.kind === "short" ? (post.photo ? 1 : 0) : a.pictures(post);
    if (!count) return undefined;
    if (post.kind === "pdf") {
      const pages: Buffer[] = [];
      for (let n = 0; n < count; n++) pages.push(await a.picture(post, n));
      const v = await start<{ uploadUrl: string; document: string }>(a, "documents");
      await call(a, v.uploadUrl, { method: "PUT", bytes: pdfFromJpegs(pages, 1080, 1350) });
      return { media: { id: v.document, title: `${title}.pdf` } };
    }
    if (count === 1) return { media: { id: await image(a, await a.picture(post, 0)), altText: title } };
    const images: { id: string; altText: string }[] = [];
    for (let n = 0; n < Math.min(count, 20); n++) images.push({ id: await image(a, await a.picture(post, n)), altText: `${title} ${n + 1}` });
    return { multiImage: { images } };
  }

  return {
    ready: async (userId) => !!(await open(userId)),
    async send(userId, post) {
      const a = await open(userId);
      if (!a) throw new Error(SIGNED_OUT);
      const made = await beforePublish(() => content(a, post));
      const res = await call(a, `${API}/posts`, {
        method: "POST",
        body: {
          author: `urn:li:person:${a.accountId}`,
          commentary: littleText(post.text.linkedin ?? ""),
          visibility: "PUBLIC",
          distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
          lifecycleState: "PUBLISHED",
          isReshareDisabledByAuthor: false,
          ...(made ? { content: made } : {}),
        },
      });
      const urn = res.headers.get("x-restli-id");
      return urn ? { url: `https://www.linkedin.com/feed/update/${urn}/` } : {};
    },
    find: async () => "unknown",
  };
}
