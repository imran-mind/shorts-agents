// E57 S57.1 (#236): what each platform really gives with our permissions.
//   YouTube: views, likes, comment count (1 quota unit a read).
//   Instagram: likes and comment count; views only with the insights permission, else not available.
//   LinkedIn, a person's own posts: nothing (our permission only posts). Not available.
//   X: views, likes, replies, but each read costs money: only when the owner turns it on.
import { IG_GRAPH } from "./instagram.ts";
import { NONE, type Numbers, type Reader } from "./numbers.ts";

const num = (v: unknown): number | null => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

async function json(doFetch: typeof fetch, url: string, token: string): Promise<{ status: number; body: any }> {
  const res = await doFetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 || res.status === 403 || res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
  return { status: res.status, body };
}

/** `token` answers null when this user has that platform no longer connected: then nothing is saved. */
type Token = (userId: string) => Promise<string | null>;
const reader = (token: Token, read: (ref: string, token: string) => Promise<Numbers>): Reader => async (userId, ref) => {
  const t = await token(userId);
  if (!t) throw new Error("not connected");
  return read(ref, t);
};

export const youtubeNumbers = (token: Token, doFetch: typeof fetch = fetch): Reader =>
  reader(token, async (ref, t) => {
    const s = (await json(doFetch, `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${encodeURIComponent(ref)}`, t)).body.items?.[0]?.statistics;
    return s ? { views: num(s.viewCount), likes: num(s.likeCount), comments: num(s.commentCount) } : NONE;
  });

export const instagramNumbers = (token: Token, doFetch: typeof fetch = fetch): Reader =>
  reader(token, async (ref, t) => {
    const media = await json(doFetch, `${IG_GRAPH}/${encodeURIComponent(ref)}?fields=like_count,comments_count`, t);
    if (media.status !== 200) return NONE;
    // Without the insights permission this is refused: views stay not available.
    const views = await json(doFetch, `${IG_GRAPH}/${encodeURIComponent(ref)}/insights?metric=views`, t).then((r) => num(r.body.data?.[0]?.values?.[0]?.value), () => null);
    return { views, likes: num(media.body.like_count), comments: num(media.body.comments_count) };
  });

export const xNumbers = (token: Token, doFetch: typeof fetch = fetch): Reader =>
  reader(token, async (ref, t) => {
    const m = (await json(doFetch, `https://api.x.com/2/tweets/${encodeURIComponent(ref)}?tweet.fields=public_metrics`, t)).body.data?.public_metrics;
    return m ? { views: num(m.impression_count), likes: num(m.like_count), comments: num(m.reply_count) } : NONE;
  });
