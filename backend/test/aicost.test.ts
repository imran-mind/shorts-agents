import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkDayLimit, costLines, recordCost, totalUsd, withCost } from "../src/lib/aicost.ts";

test("E60: calls are saved with who and failed tries; the day stops at the limit", () => {
  const env = { AI_COST_FILE: join(mkdtempSync(join(tmpdir(), "cost-")), "c.jsonl"), AI_DAY_WARN_USD: "1", AI_DAY_STOP_USD: "3" };
  const now = new Date("2030-01-01T10:00:00Z");
  assert.equal(checkDayLimit(env, now), "ok");
  withCost({ user: "u", post: "p" }, () => recordCost({ provider: "claude", model: "haiku", label: "story", costUsd: 2, ok: false }, env, now));
  assert.equal(checkDayLimit(env, now), "warn");
  recordCost({ provider: "claude", model: "haiku", costUsd: 1.5, ok: true }, env, now);
  assert.throws(() => checkDayLimit(env, now), /today's limit/);
  const lines = costLines(env, "2030-01");
  assert.deepEqual([totalUsd(lines), lines[0]!.user, lines[0]!.post, lines[0]!.ok], [3.5, "u", "p", false]);
});
