import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createStore, writeJSON } from "../src/lib/store.ts";
import { statusText } from "../src/status.ts";

function tempStore(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "shorts-status-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return createStore(root, () => new Date(2026, 10, 28, 9, 0, 0));
}

test("status on a fresh project", (t) => {
  assert.equal(
    statusText(tempStore(t), {}),
    "Keys: YouTube API NO | YouTube OAuth client NO | YouTube login NO | Telegram NO\n" +
      "YouTube quota today: 0 of 10000 units\n" +
      "Hook bank: 0 | Content map: 0 (0 proven, 0 made) | Lessons: 0 | Posted: 0\n" +
      "No runs yet.",
  );
});

test("status shows keys, counts, the last run, its last 8 log lines and costs", (t) => {
  const store = tempStore(t);
  const added = "2026-11-28";
  store.contentMap.set([
    { topic: "GPS", status: "proven", added },
    { topic: "NFC", status: "made", added },
    { topic: "USB", status: "made", added },
  ]);
  writeJSON(join(store.dataDir, "youtube-token.json"), {});
  store.runState("2026-11-27").addCost(1, 1, "a");
  const run = store.runState("2026-11-28");
  run.addCost(0.25, 1, "a");
  run.mark("research");
  run.mark("hooks");
  for (let i = 1; i <= 9; i++) run.note(`line ${i}`);
  run.failed = "strategy";
  run.save();

  const text = statusText(store, { YT_API_KEY: "secret-key", TELEGRAM_BOT_TOKEN: "t" });
  assert.match(text, /YouTube API yes \| YouTube OAuth client NO \| YouTube login yes \| Telegram NO/);
  assert.match(text, /Content map: 3 \(1 proven, 2 made\)/);
  assert.match(text, /Last run 2026-11-28: done research > hooks\nFailed at: strategy\n/);
  assert.match(text, /\$0\.25 last run, \$1\.25 all runs/);
  assert.ok(!text.includes("line 1") && text.includes("09:00:00 line 2") && text.endsWith("line 9"));
  assert.ok(!text.includes("secret-key"));
});
