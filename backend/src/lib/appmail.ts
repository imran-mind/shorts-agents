// E54 S54.7 (#223): the app's emails: a post failed, a draft is ready, a post went out, the weekly summary.
// One plain layout. Each is claimed (saved on the version read) before it is sent, so there are no doubles; a failed
// send gives the claim back. A link only opens the app, which needs sign in: an email can't approve or post.
import type { AppPost, AppSettings, PostPlatform } from "../api/types.ts";
import type { Mail, Mailer } from "./mail.ts";
import { wall } from "./planner.ts";
import type { MailMark, PostStore, Stored } from "./posts.ts";

const NAMES = { youtube: "YouTube", instagram: "Instagram", linkedin: "LinkedIn", x: "X" } as const;
/** Older news is not mailed (switching the emails on must not send a pile). */
const FRESH_MS = 24 * 3_600_000;

/** A title or reason on one line, with nothing that could act as a header or control the reader's screen. */
const line = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, " ").trim().slice(0, 120);
const names = (all: PostPlatform[]) => all.map((p) => NAMES[p]).join(", ");
const titleOf = (p: AppPost) => line(p.title) || "Your post";

export const postLink = (base: string, p: AppPost): string =>
  p.status === "draft" ? `${base}/dashboard/create?set=${encodeURIComponent(p.setId ?? "")}&step=check` : `${base}/dashboard/posts?post=${encodeURIComponent(p.id)}`;

const mail = (to: string, subject: string, heading: string, lines: string[], button: string, link: string): Mail => ({ to, subject, text: [heading, "", ...lines, "", `${button}:`, link, "", "—", "Let's Go Social"].join("\n") });

/** #248: every email but Failed says where to change what we send. */
const withChoices = (m: Mail, base: string): Mail => ({ ...m, text: m.text.replace("\n\n—\n", `\n\nChange which emails you get:\n${base}/dashboard/settings?tab=notifications\n\n—\n`) });

export function failedMail(to: string, post: AppPost, platform: PostPlatform, reason: string, base: string): Mail {
  const has = post.deliveries.filter((d) => d.state === "posted").map((d) => d.platform);
  return mail(to, `Failed on ${NAMES[platform]}: ${titleOf(post)}`, `Your post did not go out on ${NAMES[platform]}`, [line(reason), ...(has.length ? [`${names(has)} already ${has.length === 1 ? "has" : "have"} it.`] : [])], "Fix it now", postLink(base, post));
}

export const readyMail = (to: string, post: AppPost, base: string): Mail =>
  withChoices(mail(to, `Draft ready: ${titleOf(post)}`, "Your draft is ready", ["Check it, then pick a time."], "Check it", postLink(base, post)), base);

export const postedMail = (to: string, post: AppPost, base: string): Mail => {
  const out = post.deliveries.filter((d) => d.state === "posted" && d.url);
  return withChoices(mail(to, `Posted: ${titleOf(post)}`, `Your post went out on ${names(out.map((d) => d.platform))}`, out.map((d) => `${NAMES[d.platform]}: ${d.url}`), "See it", postLink(base, post)), base);
};

export function weeklyMail(to: string, posts: AppPost[], today: string, base: string): Mail {
  const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const out = posts.filter((p) => p.status === "posted" && p.day && p.day >= day(-7) && p.day < today);
  const empty = [0, 1, 2, 3, 4, 5, 6].map(day).filter((d) => !posts.some((p) => p.day === d && p.status !== "draft"));
  const named = (d: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  return withChoices(mail(
    to,
    "Your week on Let's Go Social",
    out.length ? `${out.length} ${out.length === 1 ? "post" : "posts"} went out last week` : "Nothing went out last week",
    [...out.map((p) => `- ${titleOf(p)} (${names(p.deliveries.filter((d) => d.state === "posted").map((d) => d.platform))})`), "", empty.length ? `Empty days this week: ${empty.map(named).join(", ")}` : "Every day this week has a post."],
    "Plan this week",
    `${base}/dashboard/create`,
  ), base);
}

export interface MailUser {
  id: string;
  email: string | null;
  alerts: AppSettings["alerts"];
  zone: string;
}

/** Saves `next` if the post is as read, sends, and puts `was` back if sending failed. */
async function once(store: PostStore, userId: string, post: Stored<AppPost>, told: Partial<AppPost>, mailer: Mailer, message: Mail): Promise<string> {
  const tag = `mail ${userId}: ${message.subject}`;
  const claimed = { ...post, ...told, version: post.version + 1 } as Stored<AppPost>;
  if (!(await store.put<AppPost>(userId, "posts", claimed, post.version))) return `${tag}: changed, next time`;
  try {
    await mailer(message);
    return tag;
  } catch (e) {
    await store.put<AppPost>(userId, "posts", { ...post, version: claimed.version + 1 }, claimed.version);
    return `${tag} failed: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export async function appMails(store: PostStore, users: MailUser[], mailer: Mailer, base: string, now: Date): Promise<string[]> {
  const lines: string[] = [];
  for (const u of users) {
    if (!u.email) continue;
    for (const listed of await store.list<AppPost>(u.id, "posts")) {
      // Read again after each email: the last one changed it.
      for (;;) {
        const post = await store.get<AppPost>(u.id, "posts", listed.id);
        if (!post || post.deletedAt || now.getTime() - Date.parse(post.updatedAt) > FRESH_MS) break;
        const failed = post.deliveries.find((d) => !d.told && (d.state === "failed" || (post.status === "failed" && d.reason)));
        const told = post.told ?? [];
        let sent: string | null = null;
        if (failed) sent = await once(store, u.id, post, { deliveries: post.deliveries.map((d) => (d === failed ? { ...d, told: true } : d)) }, mailer, failedMail(u.email, post, failed.platform, failed.reason ?? "It did not go out", base));
        else if (u.alerts.ready && post.kind === "video" && post.status === "draft" && post.detail === "check" && !told.includes("ready"))
          sent = await once(store, u.id, post, { told: [...told, "ready"] }, mailer, readyMail(u.email, post, base));
        else if (u.alerts.posted && post.status === "posted" && !told.includes("posted") && post.deliveries.some((d) => d.url))
          sent = await once(store, u.id, post, { told: [...told, "posted"] }, mailer, postedMail(u.email, post, base));
        if (!sent) break;
        lines.push(sent);
        if (/: changed|failed: /.test(sent)) break;
      }
    }
    lines.push(...(await weekly(store, u, mailer, base, now)));
  }
  return lines;
}

/** Monday from 09:00 in the user's zone, once a week, if they have anything in the app. */
async function weekly(store: PostStore, u: MailUser, mailer: Mailer, base: string, now: Date): Promise<string[]> {
  const here = wall(u.zone, now);
  if (!u.alerts.weekly || new Date(`${here.day}T00:00:00Z`).getUTCDay() !== 1 || here.time < "09:00") return [];
  const posts = (await store.list<AppPost>(u.id, "posts")).filter((p) => !p.deletedAt);
  if (!posts.length) return [];
  const was = await store.get<MailMark>(u.id, "mail", "weekly");
  if (was?.day === here.day) return [];
  const version = was?.version ?? 0;
  if (!(await store.put(u.id, "mail", { id: "weekly", version: version + 1, day: here.day }, version))) return [];
  try {
    await mailer(weeklyMail(u.email!, posts, here.day, base));
    return [`mail ${u.id}: weekly summary`];
  } catch (e) {
    await store.put(u.id, "mail", { id: "weekly", version: version + 2, day: was?.day ?? "" }, version + 1);
    return [`mail ${u.id}: weekly summary failed: ${e instanceof Error ? e.message : String(e)}`];
  }
}

/** One of each, for `mail-test`. */
export function sampleMails(to: string, base: string): Mail[] {
  const post = { id: "sample", setId: "sample", title: "A sample post", status: "failed", day: "2030-01-07", deliveries: [{ platform: "instagram", state: "posted", url: `${base}/dashboard/create` }] } as AppPost;
  return [failedMail(to, post, "linkedin", "LinkedIn signed you out, so we could not post it.", base), readyMail(to, { ...post, status: "draft" }, base), postedMail(to, post, base), weeklyMail(to, [{ ...post, status: "posted", day: "2030-01-03" }], "2030-01-07", base)];
}
