// E47 S47.7 (#173): what Create shows under the idea box: where you stopped, this week, and what waits for you.
import type { AppPost, IdeaSet } from "@contract";
import { PLATFORMS } from "./status.ts";
import { stepsFor, type StepId } from "./steps.ts";

export interface Stopped {
  set: IdeaSet;
  note: string;
  step: StepId;
}

/** The newest idea that is not finished: no posts yet, or some still a draft. */
export function stopped(sets: IdeaSet[], posts: AppPost[]): Stopped | null {
  for (const set of [...sets].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const mine = posts.filter((p) => p.setId === set.id);
    if (mine.length && mine.every((p) => p.status !== "draft")) continue;
    const steps = stepsFor(set.mode, set.kinds);
    if (mine.some((p) => p.detail === "story")) return { set, note: "The story waits for your yes", step: "story" };
    if (mine.length) return { set, note: `${mine.filter((p) => p.detail === "approved" || p.status !== "draft").length} of ${mine.length} approved`, step: steps.includes("check") ? "check" : steps[1]! };
    const note = set.job?.status === "done" ? "The plan is ready" : set.job?.status === "working" ? "We are working on it" : "Your idea is saved";
    return { set, note, step: set.job ? steps[1]! : "share" };
  }
  return null;
}

export interface Day {
  day: string;
  today: boolean;
  posts: AppPost[];
  failed: boolean;
}

/** Monday to Sunday of the week `today` is in. */
export function week(today: string, posts: AppPost[]): Day[] {
  const at = new Date(`${today}T00:00:00Z`);
  const monday = at.getTime() - ((at.getUTCDay() + 6) % 7) * 86_400_000;
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(monday + i * 86_400_000).toISOString().slice(0, 10);
    const on = posts.filter((p) => p.day === day);
    return { day, today: day === today, posts: on.slice(0, 2), failed: on.some((p) => p.status === "failed") };
  });
}

/** Up to 3: failed posts first, then drafts to read. Not the idea already shown in Continue. */
export function waiting(posts: AppPost[], shownSet: string | undefined): { post: AppPost; note: string; action: "Fix" | "Check" }[] {
  const rest = posts.filter((p) => !shownSet || p.setId !== shownSet);
  const failed = rest
    .filter((p) => p.status === "failed")
    .map((post) => ({ post, note: `Failed on ${post.deliveries.filter((d) => d.state === "failed").map((d) => PLATFORMS[d.platform]).join(", ") || "posting"}`, action: "Fix" as const }));
  const drafts = rest.filter((p) => p.status === "draft" && (p.detail === "check" || p.detail === "story")).map((post) => ({ post, note: post.detail === "story" ? "Read the story" : "Needs your check", action: "Check" as const }));
  return [...failed, ...drafts].slice(0, 3);
}
