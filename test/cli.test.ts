// Integration: the real CLI in its own process. Only commands that change nothing (help, bad input, previews).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { ROOT } from "../src/lib/store.ts";

const cli = (...args: string[]) => {
  const r = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", ...args], { cwd: ROOT, encoding: "utf8", timeout: 60_000, env: { ...process.env, TELEGRAM_BOT_TOKEN: "" } });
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
  assert.match(b.err, /Unknown option "--fast": use --new and --topic/);
  const c = cli("step", "nope");
  assert.equal(c.code, 1);
});

test("schedule --print shows the jobs without installing them", () => {
  const { code, out } = cli("schedule", "--print");
  assert.equal(code, 0);
  assert.match(out, process.platform === "win32" ? /schtasks \/Create \/F \/TN ShortsAgent\\run/ : process.platform === "darwin" ? /com\.shortsagent\.run/ : /crontab -e/);
  assert.match(out, /tick/);
});

test("cleanup --dry-run lists and deletes nothing", () => {
  const { code, out } = cli("cleanup", "--dry-run");
  assert.equal(code, 0);
  assert.match(out, /cleanup: (nothing to delete|would free)/);
  assert.doesNotMatch(out, /^deleted /m);
});
