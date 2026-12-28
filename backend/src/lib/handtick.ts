// E52 S52.7 (#209): before a platform is open to us, the user posts by hand. At a post's time the tick emails one link
// to its Done screen (Copy text, Download, Mark as posted).
import { maskEmails } from "./seclog.ts";
import type { AppPost } from "../api/types.ts";
import type { Mail, Mailer } from "./mail.ts";
import { instant } from "./planner.ts";
import type { PostStore, Stored } from "./posts.ts";

const NAMES = { youtube: "YouTube", instagram: "Instagram", linkedin: "LinkedIn", x: "X" } as const;

export const siteBase = (env: Record<string, string | undefined>): string =>
  ((env.DASHBOARD_ORIGINS ?? env.DASHBOARD_ORIGIN ?? "").split(",")[0]?.trim() || "http://127.0.0.1:4789").replace(/\/+$/, "");

export function handMail(to: string, post: AppPost, base: string): Mail {
  const where = post.byHand!.map((p) => NAMES[p]).join(", ");
  const link = `${base}/dashboard/create?set=${encodeURIComponent(post.setId ?? "")}&step=done&ids=${encodeURIComponent(post.id)}`;
  return { to, subject: `Time to post on ${where}`, text: [`It is time to post on ${where}.`, "", `Copy the text and download the picture or video here:`, link, "", "Then mark it as posted.", "", "—", "Let's Go Social"].join("\n") };
}

/** One email for each post whose time has come. A failed email is tried again on the next tick. */
export async function handReminders(store: PostStore, users: { id: string; email: string | null }[], mailer: Mailer, base: string, now: Date): Promise<string[]> {
  const lines: string[] = [];
  for (const u of users) {
    if (!u.email) continue;
    for (const post of await store.list<AppPost>(u.id, "posts")) {
      if (post.deletedAt || post.status !== "scheduled" || !post.byHand?.length || post.remindedAt || !post.day) continue;
      const time = post.times[post.byHand[0]!];
      if (!time || instant(post.zone ?? "UTC", post.day, time) > now.getTime()) continue;
      try {
        await mailer(handMail(u.email, post, base));
        // Someone else saved it meanwhile: the next tick sees their version.
        await store.put<AppPost>(u.id, "posts", { ...(post as Stored<AppPost>), remindedAt: now.toISOString(), version: post.version + 1 }, post.version);
        lines.push(`reminder ${u.id}: ${post.id}`);
      } catch (e) {
        lines.push(`reminder ${u.id}: ${post.id} failed: ${maskEmails(e)}`);
      }
    }
  }
  return lines;
}
