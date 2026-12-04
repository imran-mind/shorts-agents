import { test } from "node:test";
import assert from "node:assert/strict";
import { crontab, describe, install, parseRunAt, plist, remove, windowsJobs } from "../src/lib/osjobs.ts";

const plan = { root: "/home/me/shorts agent", node: "/usr/bin/node", runAt: "09:15", tickMinutes: 30, log: "/home/me/shorts agent/data/agent.log" };

test("parseRunAt: 24-hour HH:MM only", () => {
  assert.deepEqual(parseRunAt("09:15"), { hour: 9, minute: 15 });
  assert.deepEqual(parseRunAt("23:59"), { hour: 23, minute: 59 });
  for (const bad of ["9:15", "24:00", "09:60", "9am"]) assert.throws(() => parseRunAt(bad), /ops.runAt/);
});

test("launchd plists: daily run at the time, tick every N minutes, both log to agent.log", () => {
  const run = plist(plan, "run");
  assert.match(run, /<string>com.shortsagent.run<\/string>/);
  assert.match(run, /<key>Hour<\/key><integer>9<\/integer><key>Minute<\/key><integer>15<\/integer>/);
  assert.match(run, /<string>\/usr\/bin\/node<\/string><string>--import<\/string><string>tsx<\/string><string>src\/cli.ts<\/string><string>run<\/string>/);
  assert.match(run, /<key>WorkingDirectory<\/key><string>\/home\/me\/shorts agent<\/string>/);
  assert.match(plist(plan, "tick"), /<key>StartInterval<\/key><integer>1800<\/integer>/);
  assert.match(plist({ ...plan, root: "/a&b" }, "tick"), /\/a&amp;b/);
});

test("crontab lines: quoted paths, local time, appended log", () => {
  const [run, tick] = crontab(plan);
  assert.equal(run, "15 9 * * * cd '/home/me/shorts agent' && '/usr/bin/node' --import tsx src/cli.ts run >> '/home/me/shorts agent/data/agent.log' 2>&1  # shorts-agent run");
  assert.match(tick ?? "", /^\*\/30 \* \* \* \* .* tick >> .*# shorts-agent tick$/);
  assert.match(crontab({ ...plan, tickMinutes: 120 })[1] ?? "", /^0 \*\/2 /);
});

test("Windows: a .cmd wrapper and schtasks arguments per job", () => {
  const [run, tick] = windowsJobs({ ...plan, root: "C:/shorts", node: "C:/nvm/node.exe", log: "C:/shorts/data/agent.log" });
  assert.ok(run?.script.includes('cd /d "C:/shorts"'));
  assert.ok(run?.script.includes('"C:/nvm/node.exe" --import tsx src\\cli.ts run >> "C:/shorts/data/agent.log" 2>&1'));
  assert.ok(run?.script.includes("\r\n"));
  assert.deepEqual(run?.args.slice(0, 4), ["/Create", "/F", "/TN", "ShortsAgent\\run"]);
  assert.deepEqual(run?.args.slice(-4), ["/SC", "DAILY", "/ST", "09:15"]);
  assert.deepEqual(tick?.args.slice(-4), ["/SC", "MINUTE", "/MO", "30"]);
});

test("install/remove call the OS tools; Linux only prints", () => {
  const calls: string[] = [];
  const exec = (f: string, a: string[]) => void calls.push([f, ...a].join(" "));
  assert.match(install(plan, "linux", exec).join("\n"), /crontab -e[\s\S]*# shorts-agent tick/);
  assert.deepEqual(calls, []);
  assert.match(remove(plan.root, "linux", exec)[0] ?? "", /crontab -e/);
  assert.match(describe(plan, "darwin"), /com.shortsagent.run.plist/);
  assert.ok(describe(plan, "win32").includes("schtasks /Create /F /TN ShortsAgent\\run"));
  const gone = remove(plan.root, "win32", () => {
    throw new Error("not found");
  });
  assert.deepEqual(gone, ["Not installed: ShortsAgent\\run", "Not installed: ShortsAgent\\tick"]);
});
