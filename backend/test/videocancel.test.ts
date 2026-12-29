// E25 S25.4: cancel a video in the new app, and the notices.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createDashboard } from "../src/api/server.ts";
import { DASHBOARD_HEADER, type AppPost, type IdeaSet } from "../src/api/types.ts";
import { features, openFeatures, setFeatures } from "../src/lib/features.ts";
import { filePosts, type Stored } from "../src/lib/posts.ts";
import { createStore } from "../src/lib/store.ts";

const ROOT = join(import.meta.dirname, "..");

test("cancel stops the job and its children, gives the use back and clears the draft; notices", async (t) => {
  const r = mkdtempSync(join(tmpdir(), "shorts-cancel-"));
  const config = JSON.parse(readFileSync(join(ROOT, "config.json"), "utf8"));
  writeFileSync(join(r, "config.json"), JSON.stringify({ ...config, channel: "@me" }));
  cpSync(join(ROOT, "config"), join(r, "config"), { recursive: true });
  const was = features();
  const on = openFeatures();
  on.sections.unifiedApp = { visible: true };
  setFeatures(on);
  let child: ChildProcess | undefined;
  const store = createStore(r);
  const server = createDashboard({
    store,
    root: r,
    env: { ANTHROPIC_API_KEY: "x" },
    // A job that starts its own child, like a run that started the renderer.
    spawnCli: () => (child = spawn(process.execPath, ["-e", "require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});setInterval(()=>{},1000)"], { stdio: "ignore" })),
  });
  await new Promise<void>((d) => server.listen(0, "127.0.0.1", d));
  t.after(() => {
    child?.kill("SIGKILL");
    server.close();
    setFeatures(was);
    rmSync(r, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/app`;
  const get = async <T>(path: string) => (await (await fetch(base + path)).json()) as T;
  const post = async <T>(path: string, body: unknown) => {
    const res = await fetch(base + path, { method: "POST", headers: { [DASHBOARD_HEADER]: "1", "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as T };
  };
  const made = (await post<IdeaSet>("/sets", { idea: "Teach loops", mode: "video" })).body;
  const posts = filePosts(store.dataDir);
  const user = store.storage().user;
  const set = (await posts.get<IdeaSet>(user, "sets", made.id)) as Stored<IdeaSet>;
  const story = { lines: Array.from({ length: 4 }, (_, i) => ({ text: `Step ${i}: a loop repeats a step until a rule says stop, so you never write it twice.` })) } as IdeaSet["story"];
  await posts.put<IdeaSet>(user, "sets", { ...set, story, version: set.version + 1 }, set.version);

  const first = await post("/sets/video", { id: made.id });
  assert.deepEqual(first, { status: 200, body: { message: "Your video is being made" } });
  const used = async () => (await get<{ videos: { used: number } }>("/usage")).videos.used;
  assert.equal(await used(), 1);
  assert.deepEqual((await get<{ items: unknown[] }>("/notices")).items, []);
  const exited = new Promise((d) => child!.once("exit", d));
  assert.equal((await post("/sets/video/cancel", { id: made.id })).status, 200);
  await exited;
  assert.equal(await used(), 0);
  const after = await posts.get<IdeaSet>(user, "sets", made.id);
  assert.equal(after!.videoAsked, undefined);
  assert.ok((await posts.list<AppPost>(user, "posts")).every((p) => p.deletedAt));
  assert.equal((await post("/sets/video/cancel", { id: made.id })).status, 404);

  // Made again: with no run file and no job after the start-up time, it is announced as stopped.
  assert.equal((await post("/sets/video", { id: made.id })).status, 200);
  const again = (await posts.get<IdeaSet>(user, "sets", made.id)) as Stored<IdeaSet>;
  child!.kill("SIGKILL");
  await new Promise((d) => child!.once("exit", d));
  await posts.put<IdeaSet>(user, "sets", { ...again, videoAsked: "2026-01-01T00:00:00.000Z", version: again.version + 1 }, again.version);
  const [notice] = (await get<{ items: { ready: boolean; setId: string }[] }>("/notices")).items;
  assert.deepEqual([notice!.ready, notice!.setId], [false, made.id]);
});
