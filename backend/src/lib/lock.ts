// One pipeline at a time: data/run.lock holds the process id of the run in progress.
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const STALE_MS = 2 * 60 * 60 * 1000;

const codeOf = (e: unknown) => (e as NodeJS.ErrnoException).code;

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0); // signal 0 only checks that the process exists
    return true;
  } catch (e) {
    return codeOf(e) === "EPERM"; // exists, but belongs to someone else
  }
}

function readPid(path: string): number | null {
  try {
    return Number.parseInt(readFileSync(path, "utf8"), 10) || null;
  } catch {
    return null;
  }
}

function tryCreate(path: string): boolean {
  try {
    writeFileSync(path, String(process.pid), { flag: "wx" }); // fails if the file exists
    return true;
  } catch (e) {
    if (codeOf(e) === "EEXIST") return false;
    throw e;
  }
}

function isStale(path: string): boolean {
  const stat = statSync(path, { throwIfNoEntry: false });
  if (!stat || Date.now() - stat.mtimeMs > STALE_MS) return true;
  const pid = readPid(path);
  return pid !== null && !isRunning(pid); // the run was killed or the machine restarted
}

/** Runs `fn` while holding the lock; throws if another run holds it. */
export async function withLock<T>(path: string, fn: () => Promise<T>): Promise<T> {
  mkdirSync(dirname(path), { recursive: true });
  if (!tryCreate(path)) {
    if (isStale(path)) rmSync(path, { force: true });
    if (!tryCreate(path))
      throw new Error(
        `Another run is in progress (process ${readPid(path) ?? "unknown"}). Wait for it to finish, or delete ${path} if you're sure it isn't running.`,
      );
  }
  try {
    return await fn();
  } finally {
    if (readPid(path) === process.pid) rmSync(path, { force: true });
  }
}

/** True while a live process holds this lock (not stale). Used for the one-video-at-a-time limit across users. */
export function runLockAlive(path: string): boolean {
  const stat = statSync(path, { throwIfNoEntry: false });
  return !!stat && !isStale(path);
}
