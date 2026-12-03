import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { ChildProcess } from "node:child_process";
import { allowed, createDashboard, insideRoots, parseRange } from "../src/dashboard/server.ts";
import { createStore, ROOT } from "../src/lib/store.ts";

test("parseRange", () => {
  assert.deepEqual(parseRange("bytes=0-99", 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRange("bytes=900-", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=-100", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=0-5000", 1000), { start: 0, end: 999 });
  assert.equal(parseRange("bytes=1000-", 1000), null);
  assert.equal(parseRange("bytes=-", 1000), null);
  assert.equal(parseRange("items=0-1", 1000), null);
});

test("allowed: our host only; POSTs need our header and origin", () => {
  const h = (headers: Record<string, string>, method = "GET") => allowed({ method, headers }, 4777);
  assert.ok(h({ host: "127.0.0.1:4777" }));
  assert.ok(h({ host: "localhost:4777" }));
  assert.ok(!h({ host: "evil.example:4777" })); // DNS rebinding
  assert.ok(!h({ host: "127.0.0.1:4777" }, "POST"));
  assert.ok(h({ host: "127.0.0.1:4777", "x-shorts-dashboard": "1", origin: "http://127.0.0.1:4777" }, "POST"));
  assert.ok(!h({ host: "127.0.0.1:4777", "x-shorts-dashboard": "1", origin: "https://evil.example" }, "POST"));
});

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "shorts-dash-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  mkdirSync(join(root, "video", "out"), { recursive: true });
  writeFileSync(join(root, "video", "out", "e05.mp4"), Buffer.from("0123456789"));
  writeFileSync(join(root, "secret.txt"), "no");
  const store = createStore(root);
  const run = store.runState("2026-12-04");
  Object.assign(run, { episode: "e05", approval: { episode: "e05", version: 1, status: "asked", channel: "local", history: [] } });
  run.done.push("research", "cover");
  run.save();
  const children: (EventEmitter & { pid: number })[] = [];
  const spawned: string[] = [];
  const spawnCli = (args: string[]) => {
    spawned.push(args.join(" "));
    const c = Object.assign(new EventEmitter(), { pid: 100 + children.length });
    children.push(c);
    return c as unknown as ChildProcess;
  };
  const server = createDashboard({ store, root, env: {}, spawnCli, now: () => new Date("2026-12-04T10:00:00Z") });
  return new Promise<{ base: string; children: typeof children; spawned: string[]; store: typeof store; root: string }>((done) =>
    server.listen(0, "127.0.0.1", () => {
      t.after(() => server.close());
      done({ base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, children, spawned, store, root });
    }),
  );
}

const post = (url: string) => fetch(url, { method: "POST", headers: { "x-shorts-dashboard": "1" } });

test("server: page, state, commands (409 while one runs), approve starts a tick", async (t) => {
  const s = await setup(t);
  assert.match(await (await fetch(s.base + "/")).text(), /Shorts Agent/);
  const state = await (await fetch(s.base + "/api/state")).json();
  assert.deepEqual([state.run.date, state.run.done, state.runs, state.job], ["2026-12-04", ["research", "cover"], ["2026-12-04"], null]);
  assert.ok(state.needs.some((n: string) => /e05 v1 is waiting for your approval/.test(n)));

  assert.equal((await fetch(s.base + "/api/cmd?c=plan", { method: "POST" })).status, 403); // no header
  assert.equal((await post(s.base + "/api/cmd?c=rm")).status, 400);
  assert.equal((await post(s.base + "/api/cmd?c=plan")).status, 202);
  const busy = await post(s.base + "/api/cmd?c=run");
  assert.deepEqual([busy.status, (await busy.json()).error], [409, '"plan" is still running']);
  assert.equal((await (await fetch(s.base + "/api/state")).json()).job.cmd, "plan");
  s.children[0]?.emit("exit", 0);
  const approve = await (await post(s.base + "/api/approve?ep=e05")).json();
  assert.match(approve.message, /^Approved e05 v1/);
  assert.equal(approve.tick, "started");
  assert.deepEqual(s.spawned, ["plan", "tick"]);
  const after = await (await fetch(s.base + "/api/state")).json();
  assert.deepEqual([after.run.approval.status, after.run.approval.by, after.last.cmd], ["approved", "dashboard", "plan"]);
});

test("media: only files under video/out, archive and data; range requests", async (t) => {
  const s = await setup(t);
  const full = await fetch(`${s.base}/media?p=${encodeURIComponent(join(s.root, "video", "out", "e05.mp4"))}`);
  assert.deepEqual([full.status, full.headers.get("content-type"), await full.text()], [200, "video/mp4", "0123456789"]);
  const part = await fetch(`${s.base}/media?p=video/out/e05.mp4`, { headers: { range: "bytes=2-4" } });
  assert.deepEqual([part.status, part.headers.get("content-range"), await part.text()], [206, "bytes 2-4/10", "234"]);
  assert.equal((await fetch(`${s.base}/media?p=${encodeURIComponent(join(s.root, "secret.txt"))}`)).status, 404);
  assert.equal((await fetch(`${s.base}/media?p=video/out/../../secret.txt`)).status, 404);
  assert.equal((await fetch(`${s.base}/media?p=config.json`)).status, 404);
  assert.ok(insideRoots(join(s.root, "video", "out", "e05.mp4"), [join(s.root, "video", "out")]));
});
