// Integration: the real CLI in its own process. Only commands that change nothing (help, bad input, previews).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { ROOT } from "../src/lib/store.ts";

const cli = (...args: string[]) => {
  const r = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", ...args], { cwd: ROOT, encoding: "utf8", timeout: 60_000, env: { ...process.env, TELEGRAM_BOT_TOKEN: "", MONGODB_URI: "" } }); // never the real database in .env
  return { code: r.status, out: r.stdout, err: r.stderr };
};

test("help lists every command", () => {
  const { code, out } = cli("help");
  assert.equal(code, 0);
  for (const c of ["status", "plan", "run", "step", "tick", "approve", "posted", "schedule", "unschedule", "cleanup", "dashboard", "login", "--topic"]) assert.ok(out.includes(c), c);
});

test("unknown command and bad options fail with a clear message and exit 1", () => {
  const a = cli("frobnicate");
  assert.equal(a.code, 1);
  assert.match(a.err, /Unknown command "frobnicate"/);
  const b = cli("plan", "--fast");
  assert.equal(b.code, 1);
  assert.match(b.err, /Unknown option "--fast": use --new, --topic "<topic>" and --layout/);
  const c = cli("step", "nope");
  assert.equal(c.code, 1);
});

test("schedule --print shows the jobs without installing them", () => {
  const { code, out } = cli("schedule", "--print");
  assert.equal(code, 0);
  assert.match(out, process.platform === "win32" ? /schtasks \/Create \/F \/TN ShortsAgent\\tick/ : process.platform === "darwin" ? /com\.shortsagent\.tick/ : /crontab -e/);
  assert.match(out, /tick/);
  assert.doesNotMatch(out, /ShortsAgent.run|shortsagent\.run|src\/cli\.ts run/);
});

test("autorun refuses a date that isn't one", () => {
  const { code, err } = cli("autorun", "--date", "2026-02-30");
  assert.equal(code, 1);
  assert.match(err, /Usage: autorun \[--date YYYY-MM-DD\]/);
});

test("cleanup --dry-run lists and deletes nothing", () => {
  const { code, out } = cli("cleanup", "--dry-run");
  assert.equal(code, 0);
  assert.match(out, /cleanup: (nothing to delete|would free)/);
  assert.doesNotMatch(out, /^deleted /m);
});
