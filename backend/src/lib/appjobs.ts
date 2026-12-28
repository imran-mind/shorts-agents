// E47 S47.6 (#172): the work behind "Working on it". The state is on the set, so leaving and coming back shows the
// truth; a job left "working" by a restart reads as failed, and the same job never runs twice.
import { createHash, randomUUID } from "node:crypto";
import type { IdeaSet, SetJob } from "../api/types.ts";
import { trackEvent } from "./events.ts";
import type { PostStore, Stored } from "./posts.ts";

export const STOPPED = "It stopped before it finished. Try again.";

export type JobResult = Partial<Pick<IdeaSet, "points" | "angles" | "story">>;
export type JobWork = (set: IdeaSet, step: (n: number) => Promise<void>) => Promise<JobResult>;

export type JobKind = "plan" | "story" | "drafts";
const FIELD = { plan: "job", story: "storyJob", drafts: "draftsJob" } as const;

/** What the job was made from: a change means it has to run again. */
export const jobKey = (s: IdeaSet, kind: JobKind = "plan"): string =>
  createHash("sha256")
    .update(JSON.stringify(kind === "plan" ? [s.idea, s.mode, s.sources] : kind === "story" ? [s.idea, s.sources, s.points, s.language, ...(s.videoLength ? [s.videoLength] : [])] : [s.idea, s.sources, s.points, s.kinds, s.platforms, s.videoAsked ?? ""]))
    .digest("hex")
    .slice(0, 16);

export function createJobs(now: () => Date = () => new Date()) {
  const server = randomUUID();
  const running = new Set<string>();

  async function update(store: PostStore, userId: string, id: string, change: (s: Stored<IdeaSet>) => Partial<IdeaSet>): Promise<IdeaSet | null> {
    for (let i = 0; i < 20; i++) {
      const set = await store.get<IdeaSet>(userId, "sets", id);
      if (!set || set.deletedAt) return null;
      const next = { ...set, ...change(set), version: set.version + 1, updatedAt: now().toISOString() };
      if (await store.put<IdeaSet>(userId, "sets", next, set.version)) return next;
    }
    throw new Error("could not save the job");
  }

  /** The set as it really is now. */
  const seen = <S extends IdeaSet>(userId: string, set: S): S => {
    let out = set;
    for (const [kind, field] of Object.entries(FIELD)) {
      const job = set[field];
      if (job?.status === "working" && !(job.server === server && running.has(`${userId}/${set.id}/${kind}`))) out = { ...out, [field]: { ...job, status: "failed", error: STOPPED } };
    }
    return out;
  };

  /** Starts the job unless it is running, or already done for the same input. A failed one needs `retry`. */
  async function start(store: PostStore, userId: string, set: IdeaSet, work: JobWork, retry: boolean, kind: JobKind = "plan"): Promise<IdeaSet> {
    const key = `${userId}/${set.id}/${kind}`;
    const field = FIELD[kind];
    const of = jobKey(set, kind);
    const was = seen(userId, set);
    const before = was[field];
    if (running.has(key) || (before?.of === of && (before.status === "done" || (before.status === "failed" && !retry)))) return was;
    running.add(key);
    const job: SetJob = { status: "working", step: 0, of, server };
    const started = await update(store, userId, set.id, () => ({ [field]: job }));
    if (!started) {
      running.delete(key);
      return set;
    }
    const step = async (n: number) => void (await update(store, userId, set.id, () => ({ [field]: { ...job, step: n } })));
    const from = now().getTime();
    const finished = (ok: boolean) => trackEvent("AppJobFinished", { userId, job: kind, ok, durationMs: now().getTime() - from });
    void work(started, step)
      .then((result) => (finished(true), update(store, userId, set.id, () => ({ ...result, [field]: { ...job, status: "done" } }))))
      .catch(async (e: unknown) => {
        console.error("app job failed:", e instanceof Error ? e.message : e);
        finished(false);
        await update(store, userId, set.id, (s) => ({ [field]: { ...(s[field] ?? job), status: "failed", error: "We could not finish. Your idea is kept. Try again." } }));
      })
      .catch(() => undefined)
      .finally(() => running.delete(key));
    return started;
  }

  return { start, seen };
}
export type Jobs = ReturnType<typeof createJobs>;
