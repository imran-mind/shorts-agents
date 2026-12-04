import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { venvPython } from "../src/lib/video.ts";

const VIDEO = join(import.meta.dirname, "..", "video");

test("voice.py text logic (Python unit tests)", (t) => {
  const python = venvPython(VIDEO);
  if (!existsSync(python)) return t.skip("no Python venv in video/tts/.venv");
  const r = spawnSync(python, ["-m", "unittest", "tts/test_voice.py"], { cwd: VIDEO, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});
