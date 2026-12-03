// The text printed by the `status` command.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { shown } from "./lib/scriptCheck.ts";
import type { Store } from "./lib/store.ts";
import { DAILY_QUOTA, unitsUsed } from "./lib/youtube.ts";

/** What `plan` prints at the end: the script, its fact check and the cost. */
export function planReport(run: { script?: unknown; factcheck?: unknown; style?: unknown; topic?: unknown; costUsd: number }): string {
  const script = run.script as { title: string; slug: string; lines: string[]; words?: number; hookType?: string } | undefined;
  if (!script?.lines) return `No script yet. Claude cost so far: $${run.costUsd.toFixed(2)}`;
  const topic = run.topic as { topic?: string; twist?: string } | undefined;
  const fc = run.factcheck as
    | { pass: boolean; rounds: number; sources: unknown[]; rewrites: unknown[]; flags: { severity: string; line: number; problem: string }[] }
    | undefined;
  const lines = [
    "",
    `${script.title}   [${script.slug}]`,
    `Topic: ${topic?.topic ?? "?"} · style ${typeof run.style === "string" ? run.style : "?"} · hook ${script.hookType ?? "?"} · ${script.words ?? "?"} words`,
    ...(topic?.twist ? [`Twist: ${topic.twist}`] : []),
    "",
    ...script.lines.map((l, i) => `${String(i).padStart(2)}  ${shown(l)}`),
    "",
  ];
  if (!fc) lines.push("Fact check: not run yet");
  else {
    lines.push(
      `Fact check: ${fc.pass ? "PASS" : "FAIL"} after ${fc.rounds} check(s), ${fc.rewrites.length} line(s) rewritten, ${fc.sources.length} sources`,
    );
    for (const f of fc.flags) lines.push(`  ${f.severity} · line ${f.line}: ${f.problem}`);
  }
  lines.push(`Claude cost: $${run.costUsd.toFixed(2)}`);
  return lines.join("\n");
}

export function statusText(store: Store, env: NodeJS.ProcessEnv): string {
  const has = (...keys: string[]) => (keys.every((k) => env[k]) ? "yes" : "NO");
  const loggedIn = existsSync(join(store.dataDir, "youtube-token.json")) ? "yes" : "NO";
  const topics = store.contentMap.get();
  const count = (status: string) => topics.filter((t) => t.status === status).length;

  const lines = [
    `Keys: YouTube API ${has("YT_API_KEY")} | YouTube OAuth client ${has("YT_CLIENT_ID", "YT_CLIENT_SECRET")} | ` +
      `YouTube login ${loggedIn} | Telegram ${has("TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID")}`,
    `YouTube quota today: ${unitsUsed(store.dataDir, store.today())} of ${DAILY_QUOTA} units`,
    `Hook bank: ${store.hookBank.get().length} | Content map: ${topics.length} ` +
      `(${count("proven")} proven, ${count("made")} made) | ` +
      `Lessons: ${store.lessons.get().length} | Posted: ${store.posted.get().length}`,
  ];

  const runs = store.allRuns().map((id) => store.runState(id));
  const last = runs.at(-1);
  if (!last) return [...lines, "No runs yet."].join("\n");

  const total = runs.reduce((sum, r) => sum + r.costUsd, 0);
  lines.push(`Last run ${last.date}: done ${last.done.join(" > ") || "-"}`);
  if (last.current) lines.push(`Current step: ${last.current}`);
  if (last.failed) lines.push(`Failed at: ${last.failed}`);
  lines.push(`Claude cost: $${last.costUsd.toFixed(2)} last run, $${total.toFixed(2)} all runs`);
  lines.push(...last.log.slice(-8).map((l) => `  ${l}`));
  return lines.join("\n");
}
