// E47 S47.6 (#172): the work behind "Working on it". The state is on the set, so leaving and coming back shows the
// truth; a job left "working" by a restart reads as failed, and the same job never runs twice.
import { createHash, randomUUID } from "node:crypto";
import type { IdeaSet, SetJob } from "../api/types.ts";
import type { PostStore, Stored } from "./posts.ts";

export const STOPPED = "It stopped before it finished. Try again.";

export type JobResult = Partial<Pick<IdeaSet, "points" | "angles">>;
export type JobWork = (set: IdeaSet, step: (n: number) => Promise<void>) => Promise<JobResult>;

/** What the job was made from: a change means it has to run again. */
export const jobKey = (s: IdeaSet): string => createHash("sha256").update(JSON.stringify([s.idea, s.mode, s.sources])).digest("hex").slice(0, 16);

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
  const seen = <S extends IdeaSet>(userId: string, set: S): S =>
    set.job?.status === "working" && !(set.job.server === server && running.has(`${userId}/${set.id}`)) ? { ...set, job: { ...set.job, status: "failed", error: STOPPED } } : set;

  /** Starts the job unless it is running, or already done for the same input. A failed one needs `retry`. */
  async function start(store: PostStore, userId: string, set: IdeaSet, work: JobWork, retry: boolean): Promise<IdeaSet> {
    const key = `${userId}/${set.id}`;
    const of = jobKey(set);
    const was = seen(userId, set);
    if (running.has(key) || (was.job?.of === of && (was.job.status === "done" || (was.job.status === "failed" && !retry)))) return was;
    running.add(key);
    const job: SetJob = { status: "working", step: 0, of, server };
    const started = await update(store, userId, set.id, () => ({ job }));
    if (!started) {
      running.delete(key);
      return set;
    }
    const step = async (n: number) => void (await update(store, userId, set.id, () => ({ job: { ...job, step: n } })));
    void work(started, step)
      .then((result) => update(store, userId, set.id, () => ({ ...result, job: { ...job, status: "done" } })))
      .catch((e: unknown) => update(store, userId, set.id, (s) => ({ job: { ...(s.job ?? job), status: "failed", error: "We could not finish. Your idea is kept. Try again." } })).then(() => console.error("app job failed:", e instanceof Error ? e.message : e)))
      .catch(() => undefined)
      .finally(() => running.delete(key));
    return started;
  }

  return { start, seen };
}
export type Jobs = ReturnType<typeof createJobs>;
