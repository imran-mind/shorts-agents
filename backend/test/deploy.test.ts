import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "../src/lib/store.ts";

// E15: the example files are committed; real values belong only in deploy/prod.env and backend/.env (git-ignored).
const DEFAULTS: Record<string, string> = { MONGODB_DB: "shorts_agent", JOBS_PARALLEL: "1", FEATURES_ENV: "production" }; // E21: not a secret

for (const file of ["../deploy/prod.env.example", ".env.example"]) {
  test(`${file} holds no real values (only placeholders and safe defaults)`, () => {
    const filled = readFileSync(join(ROOT, file), "utf8")
      .split(/\r?\n/)
      .map((l) => /^([A-Z_]+)=(.*)$/.exec(l.trim()))
      .filter((m): m is RegExpExecArray => !!m && m[2] !== "" && DEFAULTS[m[1]!] !== m[2]);
    assert.deepEqual(filled.map((m) => m[1]), [], `put these in deploy/prod.env or backend/.env instead: ${filled.map((m) => m[1]).join(", ")}`);
  });
}
