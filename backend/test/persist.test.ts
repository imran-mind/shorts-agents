// Opening the store: file mode (no MONGODB_URI) changes nothing; with MongoDB (MONGODB_TEST_URI) the profile is
// seeded from config.json once, saves go to the database, and a fresh open reads them back.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { connectDb } from "../src/lib/db.ts";
import { exportConfig, openStore } from "../src/lib/persist.ts";
import { createStore, ROOT } from "../src/lib/store.ts";

const TEST_URI = process.env.MONGODB_TEST_URI;
function tempRoot(t: { after(f: () => void): void }): string {
  const root = mkdtempSync(join(tmpdir(), "shorts-persist-"));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test("file mode: no MONGODB_URI → config.json, saved by updateConfig as before", async (t) => {
  const root = tempRoot(t);
  const store = createStore(root);
  const opened = await openStore(store, { SHORTS_USER_ID: "imran" });
  assert.deepEqual(opened.info, { kind: "file", db: null, host: null, user: "imran" });
  await store.updateConfig((raw) => void (raw.language = "hinglish"));
  assert.equal(JSON.parse(readFileSync(join(root, "config.json"), "utf8")).language, "hinglish");
  await store.close();
});

test("MongoDB mode: seeds once from config.json, saves to the database (not the file), reopens with them", { skip: !TEST_URI && "MONGODB_TEST_URI not set" }, async (t) => {
  const root = tempRoot(t);
  const env = { MONGODB_URI: TEST_URI, MONGODB_DB: `shorts_test_${process.pid}_${Date.now()}`, SHORTS_USER_ID: "owner" };
  t.after(async () => {
    const db = await connectDb(env);
    await db?.dropDatabase();
    await db?.close();
  });
  const fileBefore = readFileSync(join(root, "config.json"), "utf8");
  const a = createStore(root);
  const first = await openStore(a, env);
  assert.equal(first.seeded, true);
  assert.equal(a.storage().kind, "mongodb");
  await a.updateConfig((raw) => void (raw.niche = "Backend and system design"));
  assert.equal(a.cfg().niche, "Backend and system design");
  assert.equal(readFileSync(join(root, "config.json"), "utf8"), fileBefore); // the file is untouched
  await a.close();

  const b = createStore(root);
  const again = await openStore(b, env);
  assert.equal(again.seeded, false);
  assert.equal(b.cfg().niche, "Backend and system design");
  await b.close();

  // Another user starts from config.json and doesn't see the owner's change.
  const c = createStore(root);
  await openStore(c, { ...env, SHORTS_USER_ID: "guest" });
  assert.notEqual(c.cfg().niche, "Backend and system design");
  await c.close();

  // db export writes the owner's profile back to config.json.
  const db = (await connectDb(env))!;
  await exportConfig(db, root);
  await db.close();
  assert.equal(JSON.parse(readFileSync(join(root, "config.json"), "utf8")).niche, "Backend and system design");
});
