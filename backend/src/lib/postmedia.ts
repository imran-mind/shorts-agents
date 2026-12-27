// E54 S54.3 (#219): the short-lived link a platform fetches one of our files by. Signed with a key this process made:
// the engine and the API server are one process, and a restart ends every link.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const MEDIA_MINUTES = 30;
/** n: which picture; -1 is the video. */
export interface MediaClaims {
  u: string;
  id: string;
  n: number;
  e: number;
}

const key = randomBytes(32);
const mac = (body: string) => createHmac("sha256", key).update(body).digest("base64url");

export function signMedia(claims: MediaClaims): string {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${body}.${mac(body)}`;
}

export function readMedia(token: string, now: number): MediaClaims | null {
  const [body, sig] = token.split(".");
  if (!body || !sig || token.length > 600) return null;
  const want = Buffer.from(mac(body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as MediaClaims;
  return c.e >= now ? c : null;
}

export const mediaLink = (base: string, u: string, id: string, n: number, now: number): string =>
  `${base.replace(/\/+$/, "")}/api/app/media?t=${encodeURIComponent(signMedia({ u, id, n, e: now + MEDIA_MINUTES * 60_000 }))}`;
