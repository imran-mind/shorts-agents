// E35 (issue #51): the platform picker's words. Pure, so node:test covers them.
import type { VideoRow } from "@contract";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "12 videos this month" and "2 drafts waiting" for the Shorts & Reels card, from GET /api/videos. */
export function shortsStats(videos: VideoRow[] | null, now = new Date()): { made: string; waiting: string } | null {
  if (!videos) return null;
  const month = now.toISOString().slice(0, 7);
  const made = videos.filter((v) => v.state === "completed" && v.startedAt.startsWith(month)).length;
  const waiting = videos.filter((v) => v.state === "review" || v.draft === "waiting" || v.draft === "ready").length;
  return { made: `${plural(made, "video")} this month`, waiting: `${plural(waiting, "draft")} waiting` };
}

/** "Namaste, Imran" from the sign-in email's name part when it reads as a name; else just "Namaste". */
export function greeting(email: string | undefined): string {
  const local = email?.split("@")[0]?.replace(/[0-9._-]+/g, " ").trim().split(/\s+/)[0] ?? "";
  if (local.length < 2 || local.length > 20) return "Namaste";
  return `Namaste, ${local[0]!.toUpperCase()}${local.slice(1).toLowerCase()}`;
}

type Kv = Pick<Storage, "getItem" | "setItem">;
const wsKey = (email: string | undefined) => `workspace:${email ?? "local"}`;

/** E35: the workspace this user last worked in (this browser), so the next sign-in opens it. */
export function rememberWorkspace(kv: Kv, email: string | undefined, ws: "shorts" | "linkedin"): void {
  kv.setItem(wsKey(email), ws);
}
export function lastWorkspace(kv: Kv, email: string | undefined): "shorts" | "linkedin" | null {
  const v = kv.getItem(wsKey(email));
  return v === "shorts" || v === "linkedin" ? v : null;
}
