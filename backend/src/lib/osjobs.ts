// `schedule` / `unschedule`: the tick as an OS job, every ops.tickMinutes. The tick starts the scheduled day's
// videos itself (`autorun`, from ops.mode/days/runAt), so changing the schedule in the dashboard needs no reinstall.
// Older installs also had a daily `run` job: install() and remove() take it away.
// macOS: launchd agents in ~/Library/LaunchAgents. Linux: crontab lines to paste. Windows: Task Scheduler (schtasks).
// The pure builders below are tested; install()/remove() are the only side effects.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface JobPlan {
  root: string; // project folder
  node: string; // absolute path of the Node 22 binary
  tickMinutes: number;
  log: string; // data/agent.log
}

export const LABEL = "com.shortsagent";
export const WIN_FOLDER = "ShortsAgent";

export function parseRunAt(s: string): { hour: number; minute: number } {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);
  if (!m) throw new Error(`ops.runAt must look like "09:15" (24-hour), not "${s}"`);
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The launchd agent: runs `node --import tsx src/cli.ts tick` every tickMinutes and appends to the log. */
export function plist(p: JobPlan, cmd: "tick" = "tick"): string {
  const when = `<key>StartInterval</key><integer>${p.tickMinutes * 60}</integer>`;
  const args = [p.node, "--import", "tsx", "src/cli.ts", cmd].map((a) => `<string>${xml(a)}</string>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${LABEL}.${cmd}</string>
<key>ProgramArguments</key><array>${args}</array>
<key>WorkingDirectory</key><string>${xml(p.root)}</string>
${when}
<key>StandardOutPath</key><string>${xml(p.log)}</string>
<key>StandardErrorPath</key><string>${xml(p.log)}</string>
</dict></plist>
`;
}

const sh = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Linux: the crontab line. */
export function crontab(p: JobPlan): string[] {
  const job = (cmd: string) => `cd ${sh(p.root)} && ${sh(p.node)} --import tsx src/cli.ts ${cmd} >> ${sh(p.log)} 2>&1`;
  const every = p.tickMinutes >= 60 ? `0 */${Math.round(p.tickMinutes / 60)} * * *` : `*/${p.tickMinutes} * * * *`;
  return [`${every} ${job("tick")}  # shorts-agent tick`];
}

/** Windows: a .cmd wrapper (schtasks /TR is limited to 261 characters) and the schtasks arguments. */
export function windowsJobs(p: JobPlan): { cmd: "tick"; wrapper: string; script: string; args: string[] }[] {
  return (["tick"] as const).map((cmd) => {
    const wrapper = join(p.root, "data", `scheduled-${cmd}.cmd`);
    const script = `@echo off\r\ncd /d "${p.root}"\r\n"${p.node}" --import tsx src\\cli.ts ${cmd} >> "${p.log}" 2>&1\r\n`;
    const when = ["/SC", "MINUTE", "/MO", String(p.tickMinutes)];
    return { cmd, wrapper, script, args: ["/Create", "/F", "/TN", `${WIN_FOLDER}\\${cmd}`, "/TR", `"${wrapper}"`, ...when] };
  });
}

export function plistPath(cmd: string, home = homedir()): string {
  return join(home, "Library", "LaunchAgents", `${LABEL}.${cmd}.plist`);
}

/** What `schedule --print` shows, and what install() does, for this platform. */
export function describe(p: JobPlan, platform = process.platform): string {
  if (platform === "darwin") return `# ${plistPath("tick")}\n${plist(p)}`;
  if (platform === "win32") return windowsJobs(p).map((j) => `# ${j.wrapper}\n${j.script.replace(/\r/g, "")}schtasks ${j.args.join(" ")}`).join("\n\n");
  return `# Add these with \`crontab -e\`:\n${crontab(p).join("\n")}`;
}

type Exec = (file: string, args: string[]) => void;
const realExec: Exec = (file, args) => void execFileSync(file, args, { stdio: "ignore", windowsHide: true });

/** Installs the jobs. Returns human lines. Linux only prints (we never edit someone's crontab). */
export function install(p: JobPlan, platform = process.platform, exec: Exec = realExec): string[] {
  mkdirSync(join(p.root, "data"), { recursive: true });
  if (platform === "darwin") {
    const file = plistPath("tick");
    mkdirSync(join(homedir(), "Library", "LaunchAgents"), { recursive: true });
    if (existsSync(file)) exec("launchctl", ["unload", file]);
    writeFileSync(file, plist(p));
    exec("launchctl", ["load", file]);
    const lines = [`Installed ${file}`];
    const old = plistPath("run");
    if (existsSync(old)) {
      exec("launchctl", ["unload", old]);
      rmSync(old);
      lines.push(`Removed the old daily run job ${old}`);
    }
    return lines;
  }
  if (platform === "win32") {
    const lines = windowsJobs(p).map((j) => {
      writeFileSync(j.wrapper, j.script);
      exec("schtasks", j.args);
      return `Installed Task Scheduler job ${WIN_FOLDER}\\${j.cmd}`;
    });
    try {
      exec("schtasks", ["/Delete", "/F", "/TN", `${WIN_FOLDER}\\run`]);
      rmSync(join(p.root, "data", "scheduled-run.cmd"), { force: true });
      lines.push(`Removed the old daily run job ${WIN_FOLDER}\\run`);
    } catch {
      // there was no old run job
    }
    return lines;
  }
  return ["Paste these into `crontab -e` (machine local time):", ...crontab(p)];
}

export function remove(root: string, platform = process.platform, exec: Exec = realExec): string[] {
  if (platform === "darwin") {
    return ["run", "tick"].map((c) => {
      const file = plistPath(c);
      if (!existsSync(file)) return `Not installed: ${file}`;
      exec("launchctl", ["unload", file]);
      rmSync(file);
      return `Removed ${file}`;
    });
  }
  if (platform === "win32") {
    return ["run", "tick"].map((c) => {
      try {
        exec("schtasks", ["/Delete", "/F", "/TN", `${WIN_FOLDER}\\${c}`]);
      } catch {
        return `Not installed: ${WIN_FOLDER}\\${c}`;
      }
      rmSync(join(root, "data", `scheduled-${c}.cmd`), { force: true });
      return `Removed ${WIN_FOLDER}\\${c}`;
    });
  }
  return ["Remove the `# shorts-agent` lines with `crontab -e`."];
}
