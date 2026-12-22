// E36 (S36.9, issue #61): the approval email. When the AI has drafted a post and the user has email on, one email per
// draft asks them to review it; the rhythm's reminder (evening or next morning) sends one more if it's still waiting.
// Links carry the post id only: a signed-out visitor signs in first and then lands on the draft (/login?next=).
import type { LinkedInPost, LinkedInProfile } from "../api/types.ts";
import type { LinkedInStore } from "./linkedin.ts";
import type { Mail, Mailer } from "./mail.ts";
import { zonedTime } from "./schedule.ts";

const TYPE_NAME: Record<LinkedInPost["type"], string> = { text: "Text post", image: "Image + text", "image-only": "Image only", carousel: "PDF carousel", "multi-image": "Multi-image", poll: "Poll", auto: "Post" };
/** The time we ask people to approve by on the posting day, so the post is ready for the day (their time zone). */
export const APPROVE_BY = "09:00";

const dayName = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const parts = (day: string) => day.split("-").map(Number) as [number, number, number];

function firstLines(text: string, max = 280): string {
  const t = text.trim().split("\n").filter((l) => l.trim()).slice(0, 3).join("\n");
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** The deep link to a page of the LinkedIn workspace. */
export const appLink = (base: string, path: string) => `${base.replace(/\/+$/, "")}/dashboard/${path}`;

/** S36.9: the email for one draft (a reminder says so). `waiting` = the user's other drafts that need review. */
export function approvalMail(to: string, post: LinkedInPost, waiting: LinkedInPost[], base: string, reminder = false): Mail {
  const v = post.versions[post.current];
  const review = appLink(base, `li-review?post=${post.id}`);
  const others = waiting.filter((p) => p.id !== post.id);
  const lines = [
    reminder ? `A reminder: your LinkedIn post for ${dayName(post.day)} is still waiting for you.` : `Your LinkedIn post for ${dayName(post.day)} is ready for your approval.`,
    "",
    `${TYPE_NAME[post.type]} · ${post.about}`,
    "",
    firstLines(v?.text ?? post.about),
    "",
    `Review & approve: ${review}`,
    `Refine with my thoughts: ${review}&refine=1`,
    "",
    `Approve by ${APPROVE_BY} on ${dayName(post.day)} to have it ready. Nothing is posted until you approve it and post it yourself.`,
  ];
  if (others.length) lines.push("", `${others.length} more ${others.length === 1 ? "draft is" : "drafts are"} waiting: ${appLink(base, "li-drafts")}`);
  lines.push("", "—", "Let's Go Social", `Notification settings: ${appLink(base, "li-rhythm")}`);
  return { to, subject: `${reminder ? "Reminder: your" : "Your"} LinkedIn post for ${dayName(post.day)} is ready for your approval`, text: lines.join("\n") };
}

/** When the reminder for a draft emailed at `emailedAt` is due: the evening (18:00) or the next morning (08:00) after it. */
export function reminderAt(profile: LinkedInProfile, emailedAt: string, tz: string): Date | null {
  const r = profile.rhythm.remind;
  if (r === "never") return null;
  const sent = new Date(emailedAt);
  const local = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(sent);
  const [y, m, d] = parts(local);
  const [hh, add] = r === "evening" ? [18, 0] : [8, 1];
  let at = zonedTime(tz, y, m - 1, d + add, hh, 0);
  if (at <= sent) at = zonedTime(tz, y, m - 1, d + add + 1, hh, 0);
  return at;
}

export interface NotifyUser {
  id: string;
  email: string | null;
  tz: string;
}

/** S36.9: sends what's due (one email per draft, one reminder) and records it on the post. One line per email. */
export async function linkedinNotify(store: LinkedInStore, users: NotifyUser[], mailer: Mailer, base: string, now: Date): Promise<string[]> {
  const lines: string[] = [];
  for (const u of users) {
    if (!u.email) continue;
    const profile = await store.profile(u.id);
    if (!profile || profile.step !== "done" || !profile.rhythm.notify.email) continue;
    const posts = await store.posts(u.id);
    const waiting = posts.filter((p) => p.status === "review");
    for (const p of waiting) {
      const reminder = !!p.emailedAt;
      if (reminder) {
        const at = p.remindedAt ? null : reminderAt(profile, p.emailedAt!, u.tz);
        if (!at || now < at) continue;
      }
      try {
        await mailer(approvalMail(u.email, p, waiting, base, reminder));
        await store.savePost(u.id, reminder ? { ...p, remindedAt: now.toISOString() } : { ...p, emailedAt: now.toISOString() });
        lines.push(`linkedin ${u.id}: ${reminder ? "reminded" : "emailed"} about ${p.day}`);
      } catch (e) {
        lines.push(`linkedin ${u.id}: the email about ${p.day} failed: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
      }
    }
  }
  return lines;
}
