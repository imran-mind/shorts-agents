// `autorun`: a scheduled day's videos. My ideas for the day first (up to ops.maxPerDay, the rest move on);
// with no ideas, one video on a topic the AI picks. The tick starts it in the background when it's due.
import { trackEvent } from "./lib/events.ts";
import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { markIdea, moveToNextDay, pickForDay } from "./lib/ideas.ts";
import { localDate, readJSON, writeJSON, type Store } from "./lib/store.ts";

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface ScheduleOps {
  mode: "on-demand" | "scheduled";
  days: readonly Weekday[];
  runAt: string; // "HH:MM", this computer's clock
  maxPerDay: number;
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** Whether today's scheduled videos should start now: scheduled mode, a chosen day, at or after runAt
 *  (so a computer that slept through runAt catches up when it wakes), and not already started today. */
export function due(now: Date, ops: ScheduleOps, lastDate: string | undefined): boolean {
  if (ops.mode !== "scheduled") return false;
  if (lastDate === localDate(now)) return false;
  if (!ops.days.includes(WEEKDAYS[now.getDay()]!)) return false;
  return hhmm(now) >= ops.runAt;
}

/** The next time a scheduled day starts, for the dashboard ("Next: Sat 5 Dec, 09:15"). Null when on demand or no days. */
export function nextStart(now: Date, ops: ScheduleOps, lastDate: string | undefined): Date | null {
  if (ops.mode !== "scheduled" || !ops.days.length) return null;
  const [h, m] = ops.runAt.split(":").map(Number);
  for (let i = 0; i < 8; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, h, m);
    if (!ops.days.includes(WEEKDAYS[d.getDay()]!)) continue;
    if (i === 0 && lastDate === localDate(now)) continue;
    return i === 0 && d < now ? now : d; // today and overdue: the next tick starts it
  }
  return null;
}

// ---------- marker and lock (data/) ----------

export const markerPath = (dataDir: string) => join(dataDir, "autorun.json");
export const lockFile = (dataDir: string) => join(dataDir, "autorun.lock");
export const autorunLog = (dataDir: string, date: string) => join(dataDir, "logs", `autorun-${date}.log`);

export interface AutorunLock {
  pid: number;
  date: string;
  log: string;
  started: string;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The running autorun, or null (a lock whose process is gone is stale and ignored). */
export function liveLock(dataDir: string, isAlive: (pid: number) => boolean = alive): AutorunLock | null {
  try {
    const lock = JSON.parse(readFileSync(lockFile(dataDir), "utf8")) as AutorunLock;
    return typeof lock.pid === "number" && isAlive(lock.pid) ? lock : null;
  } catch {
    return null;
  }
}

/** Starts `autorun --date <date>` in the background, its output in data/logs/autorun-<date>.log. */
export function spawnAutorun(root: string, dataDir: string, date: string, node = process.execPath): AutorunLock {
  const log = autorunLog(dataDir, date);
  mkdirSync(join(dataDir, "logs"), { recursive: true });
  const fd = openSync(log, "a");
  const child = spawn(node, ["--import", "tsx", "src/cli.ts", "autorun", "--date", date], {
    cwd: root,
    detached: true,
    stdio: ["ignore", fd, fd],
    windowsHide: true,
  });
  closeSync(fd);
  child.unref();
  const lock = { pid: child.pid ?? 0, date, log, started: new Date().toISOString() };
  writeFileSync(lockFile(dataDir), JSON.stringify(lock));
  return lock;
}

// ---------- the day's videos ----------

export interface Made {
  runId: string;
  ok: boolean;
  episode?: string;
  error?: string;
}

export interface AutorunDeps {
  store: Store;
  /** Makes one video on a new run: the owner's topic, or the AI's pick when undefined. */
  make: (topic: string | undefined) => Promise<Made>;
  log: (line: string) => void;
  now: () => Date;
  /** E17: how many more new videos this user may make today (undefined: no limit). */
  room?: number;
  /** E24: tells the user (Telegram, when set up) that a scheduled video was skipped. */
  notify?: (text: string) => Promise<void>;
}

/** E24: the reason a scheduled video was skipped, kept on its idea (the Create page shows it). */
export const QUOTA_SKIPPED = "daily_quota_exceeded";
export const skippedText = (title: string) => `Your scheduled video "${title}" was skipped because your daily video quota was reached.`;

/** Makes the videos for `date`, one after another. A failed idea is marked failed and the next one goes on. */
export async function autorun(date: string, deps: AutorunDeps): Promise<{ made: number; failed: number }> {
  const { store, log } = deps;
  const ops = store.cfg().ops;
  writeJSON(markerPath(store.dataDir), { date, started: deps.now().toISOString() });

  const { today: planned, moveOn } = pickForDay(store.ideas.get(), date, ops.maxPerDay);
  if (moveOn.length) {
    store.ideas.set(moveToNextDay(store.ideas.get(), moveOn.map((i) => i.id)));
    log(`autorun: ${moveOn.length} idea${moveOn.length === 1 ? "" : "s"} over the limit of ${ops.maxPerDay} a day moved to the next day`);
  }
  // E24: ideas past the user's daily quota are skipped, not moved: no surprise videos tomorrow; they can plan them again.
  const room = Math.max(0, deps.room ?? Infinity);
  const today = planned.slice(0, room);
  for (const idea of planned.slice(room)) {
    store.ideas.set(markIdea(store.ideas.get(), idea.id, { status: "skipped", error: QUOTA_SKIPPED }));
    log(`autorun: skipped "${idea.text}": the daily video quota is used up`);
    trackEvent("DailyQuotaExceeded", { source: "scheduled" });
    await deps.notify?.(skippedText(idea.text)).catch(() => {});
  }
  if (room <= 0) {
    log("autorun: the daily video quota is used up, so no video today");
    if (!planned.length) await deps.notify?.(skippedText("an AI-picked topic")).catch(() => {});
    return { made: 0, failed: 0 };
  }
  if (!today.length) {
    log(`autorun: no ideas for ${date}, so the AI picks a topic`);
    const r = await deps.make(undefined);
    log(r.ok ? `autorun: ${r.runId} made ${r.episode ?? "its video"}` : `autorun: ${r.runId} failed: ${r.error}`);
    return { made: r.ok ? 1 : 0, failed: r.ok ? 0 : 1 };
  }

  log(`autorun: ${today.length} idea${today.length === 1 ? "" : "s"} for ${date}`);
  let made = 0;
  let failed = 0;
  for (const [n, idea] of today.entries()) {
    log(`autorun: idea ${n + 1} of ${today.length}: ${idea.text}`);
    store.ideas.set(markIdea(store.ideas.get(), idea.id, { status: "making" }));
    let r: Made;
    try {
      r = await deps.make(idea.text);
    } catch (e) {
      r = { runId: "", ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    const change = r.ok
      ? { status: "made" as const, runId: r.runId, ...(r.episode ? { episode: r.episode } : {}) }
      : { status: "failed" as const, ...(r.runId ? { runId: r.runId } : {}), error: (r.error ?? "failed").slice(0, 300) };
    store.ideas.set(markIdea(store.ideas.get(), idea.id, change));
    if (r.ok) made++;
    else failed++;
    log(r.ok ? `autorun: made ${r.episode ?? r.runId}` : `autorun: failed: ${r.error}`);
  }
  log(`autorun: done, ${made} made, ${failed} failed`);
  return { made, failed };
}

/** The date the last scheduled day started (data/autorun.json). */
export const lastAutorun = (dataDir: string) => (readJSON(markerPath(dataDir), {}) as { date?: string }).date;

/** Removes the lock if it is ours. */
export function releaseLock(dataDir: string): void {
  const lock = liveLock(dataDir, () => true);
  if (!lock || lock.pid === process.pid) rmSync(lockFile(dataDir), { force: true });
}
