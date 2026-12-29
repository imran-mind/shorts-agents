// E25 S25.4: stop a job and everything it started (claude, ffmpeg, the renderer's browser).
import { execFileSync, type ChildProcess } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";

/** [pid, parent pid] of every process: /proc on Linux, `ps` elsewhere. */
function processes(): [number, number][] {
  if (process.platform === "linux")
    return readdirSync("/proc").filter((n) => /^\d+$/.test(n)).flatMap((n) => {
      try {
        // "pid (name) state ppid …": the name may hold spaces, so read after its last ")".
        const stat = readFileSync(`/proc/${n}/stat`, "utf8");
        return [[Number(n), Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1])] as [number, number]];
      } catch {
        return []; // it ended meanwhile
      }
    });
  return execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8" }).trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number) as [number, number]);
}

export function killTree(child: ChildProcess): void {
  if (child.pid && process.platform === "win32") {
    execFileSync("taskkill", ["/pid", String(child.pid), "/t", "/f"]);
    return;
  }
  // Collected before anything dies: a dead parent's children move to another parent.
  const found: number[] = [];
  if (child.pid) {
    const all = processes();
    for (let parents = [child.pid]; parents.length; ) {
      parents = all.filter(([, ppid]) => parents.includes(ppid)).map(([pid]) => pid);
      found.push(...parents);
    }
  }
  child.kill("SIGKILL");
  for (const pid of found) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already gone
    }
  }
}
