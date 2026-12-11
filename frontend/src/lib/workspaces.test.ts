import assert from "node:assert/strict";
import { test } from "node:test";
import type { VideoRow } from "@contract";
import { greeting, shortsStats } from "./workspaces.ts";

const v = (startedAt: string, state: VideoRow["state"], draft: VideoRow["draft"] = null) => ({ startedAt, state, draft }) as VideoRow;

test("picker: the Shorts card counts this month's finished videos and the drafts waiting (E35)", () => {
  const now = new Date("2026-12-11T10:00:00Z");
  const rows = [v("2026-12-01T05:00:00Z", "completed", "waiting"), v("2026-12-03T05:00:00Z", "completed", "on-youtube"), v("2026-11-29T05:00:00Z", "completed", "ready"), v("2026-12-10T05:00:00Z", "failed")];
  assert.deepEqual(shortsStats(rows, now), { made: "2 videos this month", waiting: "2 drafts waiting" });
  assert.deepEqual(shortsStats([v("2026-12-02T05:00:00Z", "completed", "approved")], now), { made: "1 video this month", waiting: "0 drafts waiting" });
  assert.equal(shortsStats(null, now), null);
});

test("picker: the greeting takes a name from the email when it looks like one (E35)", () => {
  assert.equal(greeting("imran@x.com"), "Namaste, Imran");
  assert.equal(greeting("shaikh.imran115@x.com"), "Namaste, Shaikh");
  assert.equal(greeting("a1@x.com"), "Namaste");
  assert.equal(greeting(undefined), "Namaste");
});

test("picker: the last workspace is remembered per email (E35)", async () => {
  const { lastWorkspace, rememberWorkspace } = await import("./workspaces.ts");
  const m = new Map<string, string>();
  const kv = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  assert.equal(lastWorkspace(kv, "a@x.com"), null);
  rememberWorkspace(kv, "a@x.com", "linkedin");
  assert.equal(lastWorkspace(kv, "a@x.com"), "linkedin");
  assert.equal(lastWorkspace(kv, "b@x.com"), null);
  m.set("workspace:b@x.com", "nonsense");
  assert.equal(lastWorkspace(kv, "b@x.com"), null);
});
