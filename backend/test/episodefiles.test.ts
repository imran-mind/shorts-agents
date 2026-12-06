// Each episode's own files (E17): one script file per episode, and the Claude Code rules that keep a job to its episode.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { episodeIdsIn, jobTools, readScript, sceneEditsAllowed, splitScripts, writeScript } from "../src/lib/episodefiles.ts";
import { claudeEnv } from "../src/lib/llm.ts";

const entry = (title: string) => ({ slug: "s-s", title, lines: ["a."], style: "neon", music: null });

function videoDir(t: TestContext): string {
  const d = mkdtempSync(join(tmpdir(), "shorts-epfiles-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  for (const sub of ["src/plans", "src/timing", "out/review"]) mkdirSync(join(d, sub), { recursive: true });
  return d;
}

test("scripts: the old shared scripts.json is split once into one file per episode; a file already there wins", (t) => {
  const d = videoDir(t);
  writeFileSync(join(d, "src", "scripts.json"), JSON.stringify({ e01: entry("one"), e02: entry("old two"), "../x": entry("bad") }));
  writeScript(d, "e02", entry("new two")); // splits first, then writes
  assert.ok(!existsSync(join(d, "src", "scripts.json")));
  assert.deepEqual(readdirSync(join(d, "src", "scripts")).sort(), ["e01.json", "e02.json"]); // a bad id is dropped
  assert.equal(readScript(d, "e01")?.title, "one");
  assert.equal(readScript(d, "e02")?.title, "new two");
  assert.equal(readScript(d, "e09"), null);
  assert.equal(splitScripts(d), 0); // nothing left to split
  assert.throws(() => readScript(d, "../../.env"), /isn't an episode id/);
});

test("scripts: an emptied old file (the server's mounted one it can't delete) splits nothing and stays", (t) => {
  const d = videoDir(t);
  writeFileSync(join(d, "src", "scripts.json"), "{}\n");
  assert.equal(splitScripts(d), 0);
  assert.ok(existsSync(join(d, "src", "scripts.json")));
  writeScript(d, "e01", entry("one"));
  assert.equal(readScript(d, "e01")?.title, "one");
});

test("episode ids: from every folder an episode leaves files in", (t) => {
  const d = videoDir(t);
  writeScript(d, "e01", entry("one"));
  writeFileSync(join(d, "src", "plans", "e02.json"), "{}");
  writeFileSync(join(d, "src", "timing", "e03.json"), "{}");
  writeFileSync(join(d, "out", "e04-some-slug.mp4"), "");
  writeFileSync(join(d, "out", "review", "e05.jpg"), "");
  writeFileSync(join(d, "out", "notes.txt"), "");
  assert.deepEqual(episodeIdsIn(d), ["e01", "e02", "e03", "e04", "e05"]);
});

test("job tools: reads inside the project only, other episodes denied, edits only on this episode (scenes for the owner)", (t) => {
  const d = videoDir(t);
  for (const id of ["e01", "e02", "e03"]) writeScript(d, id, entry(id));
  const user = jobTools(d, "e02", { scriptEdits: true, sceneEdits: false });
  assert.deepEqual(user.allowed, ["Read(./src/**)", "Read(./out/review/e02.jpg)", "Glob", "Grep", "Edit(./src/plans/e02.json)", "Edit(./src/scripts/e02.json)"]);
  assert.deepEqual(user.denied, ["Read(./**/e01.*)", "Read(./**/e01-*)", "Read(./**/e03.*)", "Read(./**/e03-*)"]);
  for (const r of user.allowed) assert.ok(r !== "Read" && r !== "Edit" && !r.includes(".."), `${r} reaches too far`);

  const owner = jobTools(d, "e02", { scriptEdits: false, sceneEdits: true });
  assert.ok(owner.allowed.includes("Edit(./src/scenes/**)") && owner.allowed.includes("Bash(npx tsc:*)"));
  assert.ok(!owner.allowed.includes("Edit(./src/scripts/e02.json)")); // the frame check never changes the words
  assert.throws(() => jobTools(d, "e0*", { scriptEdits: false, sceneEdits: false }), /isn't an episode id/);

  assert.equal(sceneEditsAllowed({ SHORTS_OWNER: "0" }), false);
  assert.equal(sceneEditsAllowed({ SHORTS_OWNER: "1" }), true);
  assert.equal(sceneEditsAllowed({}), true); // login off: the one user is the owner
});

test("claude's environment: the system basics and the Claude key only; app secrets and other keys never", () => {
  const env = claudeEnv({
    PATH: "/bin", Path: "C:\\Windows", HOME: "/h", USERPROFILE: "C:\\Users\\me", APPDATA: "a", TEMP: "t", HTTPS_PROXY: "http://p",
    ANTHROPIC_API_KEY: "sk-ant-x", CLAUDE_CODE_GIT_BASH_PATH: "C:\\Git\\bin\\bash.exe", "ProgramFiles(x86)": "C:\\PF86",
    SECRETS_KEY: "s", MONGODB_URI: "mongodb://u:p@h", SMTP_PASS: "p", SMTP_USER: "u", OPENAI_API_KEY: "sk-o", TELEGRAM_BOT_TOKEN: "t",
    YT_CLIENT_SECRET: "c", GOOGLE_TTS_API_KEY: "g", SHORTS_DATA_DIR: "d", GCS_BUCKET: "b", UNDEFINED: undefined,
  });
  assert.deepEqual(Object.keys(env).sort(), ["ANTHROPIC_API_KEY", "APPDATA", "CLAUDE_CODE_GIT_BASH_PATH", "HOME", "HTTPS_PROXY", "PATH", "Path", "ProgramFiles(x86)", "TEMP", "USERPROFILE"]);
});
