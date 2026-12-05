import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crontab, describe, install, parseRunAt, plist, remove, windowsJobs } from "../src/lib/osjobs.ts";

const plan = { root: "/home/me/shorts agent", node: "/usr/bin/node", tickMinutes: 30, log: "/home/me/shorts agent/data/agent.log" };

test("parseRunAt: 24-hour HH:MM only", () => {
  assert.deepEqual(parseRunAt("09:15"), { hour: 9, minute: 15 });
  assert.deepEqual(parseRunAt("23:59"), { hour: 23, minute: 59 });
  for (const bad of ["9:15", "24:00", "09:60", "9am"]) assert.throws(() => parseRunAt(bad), /ops.runAt/);
});

test("launchd plist: only the tick, every N minutes, logging to agent.log", () => {
  const tick = plist(plan);
  assert.match(tick, /<string>com.shortsagent.tick<\/string>/);
  assert.match(tick, /<key>StartInterval<\/key><integer>1800<\/integer>/);
  assert.match(tick, /<string>\/usr\/bin\/node<\/string><string>--import<\/string><string>tsx<\/string><string>src\/cli.ts<\/string><string>tick<\/string>/);
  assert.match(tick, /<key>WorkingDirectory<\/key><string>\/home\/me\/shorts agent<\/string>/);
  assert.doesNotMatch(tick, /StartCalendarInterval/);
  assert.match(plist({ ...plan, root: "/a&b" }), /\/a&amp;b/);
});

test("crontab: one tick line, quoted paths, appended log", () => {
  assert.deepEqual(crontab(plan), [
    "*/30 * * * * cd '/home/me/shorts agent' && '/usr/bin/node' --import tsx src/cli.ts tick >> '/home/me/shorts agent/data/agent.log' 2>&1  # shorts-agent tick",
  ]);
  assert.match(crontab({ ...plan, tickMinutes: 120 })[0] ?? "", /^0 \*\/2 /);
});

test("Windows: one .cmd wrapper and schtasks arguments for the tick", () => {
  const jobs = windowsJobs({ ...plan, root: "C:/shorts", node: "C:/nvm/node.exe", log: "C:/shorts/data/agent.log" });
  assert.equal(jobs.length, 1);
  const [tick] = jobs;
  assert.ok(tick?.script.includes('cd /d "C:/shorts"'));
  assert.ok(tick?.script.includes('"C:/nvm/node.exe" --import tsx src\\cli.ts tick >> "C:/shorts/data/agent.log" 2>&1'));
  assert.ok(tick?.script.includes("\r\n"));
  assert.deepEqual(tick?.args.slice(0, 4), ["/Create", "/F", "/TN", "ShortsAgent\\tick"]);
  assert.deepEqual(tick?.args.slice(-4), ["/SC", "MINUTE", "/MO", "30"]);
});

test("install/remove call the OS tools and take away an old daily run job; Linux only prints", (t) => {
  const calls: string[] = [];
  const exec = (f: string, a: string[]) => void calls.push([f, ...a].join(" "));
  // install() creates <root>/data: a temp root, never a real folder like /home/me (refused on Linux, made on Windows).
  const root = mkdtempSync(join(tmpdir(), "shorts agent-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.match(install({ ...plan, root }, "linux", exec).join("\n"), /crontab -e[\s\S]*# shorts-agent tick/);
  assert.deepEqual(calls, []);
  assert.match(remove(plan.root, "linux", exec)[0] ?? "", /crontab -e/);
  assert.match(describe(plan, "darwin"), /com.shortsagent.tick.plist/);
  assert.doesNotMatch(describe(plan, "darwin"), /shortsagent.run/);
  assert.ok(describe(plan, "win32").includes("schtasks /Create /F /TN ShortsAgent\\tick"));
  assert.ok(!describe(plan, "win32").includes("ShortsAgent\\run"));
  const gone = remove(plan.root, "win32", () => {
    throw new Error("not found");
  });
  assert.deepEqual(gone, ["Not installed: ShortsAgent\\run", "Not installed: ShortsAgent\\tick"]);
});
