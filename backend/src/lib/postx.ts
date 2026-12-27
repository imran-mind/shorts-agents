// E54 S54.5 (#221): a post on X: text, up to 4 pictures or one video. X charges per post, so nothing goes past the
// owner's monthly cap. NOT VERIFIED against X's own pages (docs.x.com was not reachable on 2026-12-27): the media
// upload calls and the prices come from third-party summaries. Try each kind on a test account first.
import type { AppPost } from "../api/types.ts";
import { beforePublish, ShortProblem } from "./postfail.ts";
import type { Sender } from "./poster.ts";

const API = "https://api.x.com/2";
const SIGNED_OUT = "X signed you out, so we could not post it.";
/** US dollars per post; one with a link costs much more. */
export const X_PRICE = { post: 0.015, withLink: 0.2 } as const;
const CHUNK = 4 * 1024 * 1024;

const LINK = /https?:\/\/\S+|\b(?:www\.)?[a-z0-9-]+\.(?:com|org|net|io|co|in|ai|app|dev)\b(?:\/\S*)?/gi;
export const xCost = (text: string): number => (new RegExp(LINK.source, "i").test(text) ? X_PRICE.withLink : X_PRICE.post);
/** X's count: a link is 23; most Latin letters are 1, everything else (emoji, Hindi, Chinese) 2. */
export function xLength(text: string): number {
  let n = 0;
  const rest = text.normalize("NFC").replace(LINK, () => ((n += 23), ""));
  for (const { segment } of new Intl.Segmenter().segment(rest)) n += /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(segment) ? 2 : [...segment].reduce((s, c) => s + (/[\u0000-\u10FF\u2000-\u200D\u2010-\u201F\u2032-\u2037]/.test(c) ? 1 : 2), 0);
  return n;
}

export interface XAccount {
  token: string;
  pictures(post: AppPost): number;
  picture(post: AppPost, n: number): Promise<Buffer>;
  video(post: AppPost): Promise<Buffer>;
}

export function xSender(
  open: (userId: string) => Promise<XAccount | null>,
  /** The owner's cap and what this month's posts cost, the one being sent included. */
  money: { cap: number; spent(): Promise<number> },
  deps: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {},
): Sender {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  async function call(a: XAccount, path: string, body?: object | FormData): Promise<any> {
    const form = body instanceof FormData;
    const res = await doFetch(`${API}${path}`, {
      method: body || path.endsWith("finalize") ? "POST" : "GET",
      headers: { authorization: `Bearer ${a.token}`, ...(body && !form ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(120_000),
    });
    const j = (await res.json().catch(() => ({}))) as { detail?: string };
    if (res.ok) return j;
    if (res.status === 401) throw new Error(SIGNED_OUT);
    if (res.status === 429) throw new ShortProblem("X has had too many requests. Try again later.");
    if (/duplicate/i.test(j.detail ?? "")) throw new Error("X refused it: you already posted these words.");
    const no = new Error(`X did not accept it (${(j.detail ?? `HTTP ${res.status}`).slice(0, 160)})`);
    throw Object.assign(no, { transient: res.status >= 500 });
  }
  const part = (bytes: Uint8Array, more: Record<string, string>): FormData => {
    const f = new FormData();
    for (const [k, v] of Object.entries(more)) f.set(k, v);
    f.set("media", new Blob([new Uint8Array(bytes)]));
    return f;
  };

  async function video(a: XAccount, bytes: Buffer): Promise<string> {
    const { data } = await call(a, "/media/upload/initialize", { media_type: "video/mp4", total_bytes: bytes.length, media_category: "tweet_video" });
    for (let i = 0; i * CHUNK < bytes.length; i++) await call(a, `/media/upload/${data.id}/append`, part(bytes.subarray(i * CHUNK, (i + 1) * CHUNK), { segment_index: String(i) }));
    let info = (await call(a, `/media/upload/${data.id}/finalize`)).data?.processing_info;
    for (let i = 0; info && info.state !== "succeeded"; i++) {
      if (info.state === "failed" || i >= 60) throw new Error("X could not get the video ready. Try again later.");
      await sleep((info.check_after_secs ?? 5) * 1000);
      info = (await call(a, `/media/upload?command=STATUS&media_id=${data.id}`)).data?.processing_info;
    }
    return data.id;
  }

  async function media(a: XAccount, post: AppPost): Promise<string[]> {
    if (post.kind === "video") return [await video(a, await a.video(post))];
    if (post.kind === "pdf") throw new Error("X takes no PDF. Post it as pictures.");
    const count = post.kind === "text" || post.kind === "short" ? (post.photo ? 1 : 0) : a.pictures(post);
    if (count > 4) throw new Error(`X takes 4 pictures and this post has ${count}. Nothing was cut.`);
    const ids: string[] = [];
    for (let n = 0; n < count; n++) ids.push((await call(a, "/media/upload", part(await a.picture(post, n), { media_category: "tweet_image" }))).data.id);
    return ids;
  }

  return {
    ready: async (userId) => !!(await open(userId)),
    async send(userId, post) {
      const a = await open(userId);
      if (!a) throw new Error(SIGNED_OUT);
      const text = post.text.x ?? "";
      if (xLength(text) > 280) throw new Error("This is over X's 280 characters. Make it shorter.");
      if ((await money.spent()) > money.cap + 1e-9) throw new Error("This month's limit for X is used up. It can go out next month.");
      const ids = await beforePublish(() => media(a, post));
      const { data } = await call(a, "/tweets", { text, ...(ids.length ? { media: { media_ids: ids } } : {}) });
      return { url: `https://x.com/i/status/${data.id}` };
    },
    find: async () => "unknown",
  };
}
