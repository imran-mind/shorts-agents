// Command router; owns the pipeline order.
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as analytics from "./agents/analytics.ts";
import * as approval from "./agents/approval.ts";
import * as cover from "./agents/cover.ts";
import * as factcheck from "./agents/factcheck.ts";
import { uploadDraft } from "./agents/draft.ts";
import * as feedback from "./agents/feedback.ts";
import * as framecheck from "./agents/framecheck.ts";
import * as hello from "./agents/hello.ts";
import * as hooks from "./agents/hooks.ts";
import * as publish from "./agents/publish.ts";
import * as replies from "./agents/replies.ts";
import * as research from "./agents/research.ts";
import * as script from "./agents/script.ts";
import * as strategy from "./agents/strategy.ts";
import * as style from "./agents/style.ts";
import * as video from "./agents/video.ts";
import { parseRunArgs } from "./lib/args.ts";
import { cleanup, cleanupDue, defaultRoots } from "./lib/cleanup.ts";
import type { Run } from "./lib/store.ts";
import { currentRunId, newRunId, readJSON, ROOT, store, writeJSON } from "./lib/store.ts";
import { ask } from "./lib/llm.ts";
import { createAuth, login, openBrowser } from "./lib/oauth.ts";
import { describe as describeJobs, install as installJobs, remove as removeJobs } from "./lib/osjobs.ts";
import { PORT, serve } from "./dashboard/server.ts";
import { telegramFromEnv } from "./lib/telegram.ts";
import { createComments, youtube } from "./lib/youtube.ts";
import { runPipeline, runStep, type Agent, type PipelineDeps } from "./pipeline.ts";
import { planReport, statusText } from "./status.ts";
import { approveLocally, processUpdates, recentRuns } from "./tick.ts";

const PLAN = ["research", "hooks", "strategy", "script", "factcheck", "style"];
const PIPE = [...PLAN, "video", "framecheck", "cover", "approval", "publish"];

// Each agent is added here by its own story.
const agents = new Map<string, Agent>([
  ["hello", (state) => hello.run(state)],
  ["research", (state) => research.run(state)],
  ["hooks", (state) => hooks.run(state)],
  ["strategy", (state) => strategy.run(state)],
  ["script", (state) => script.run(state)],
  ["factcheck", (state) => factcheck.run(state)],
  ["style", (state) => style.run(state)],
  ["video", (state) => video.run(state)],
  ["framecheck", (state) => framecheck.run(state)],
  ["cover", (state) => cover.run(state)],
  ["approval", (state) => approval.run(state)],
  ["publish", (state) => publish.run(state)],
]);

const deps: PipelineDeps = {
  store,
  agents,
  // Failures go to Telegram when it's set up; otherwise they're only in the run log.
  notify: async (text) => {
    const tg = telegramFromEnv();
    if (tg.configured()) await tg.notify(text);
  },
};

// Commands that exist but are built later: name -> story in backlog.md.
const LATER = new Map<string, string>();

const HELP = `Usage: npx tsx src/cli.ts <command>
  status                     what's connected, last run log
  plan [--new] [--topic "t"] research to fact-checked script, no video (--topic: you pick the topic)
  run [--new] [--topic "t"]  full pipeline; resumes from the last finished step
  step <name>                re-run one agent on today's run
  tick                       publish approved, replies, analytics (every 30 min)
  approve <eNN>              approve without Telegram
  posted <eNN> <link or id>  record a manual upload
  draft <eNN>                upload an approved episode as a private draft (no publish time)
  schedule [--print]         install the daily run + 30-min tick as OS jobs (--print: show only)
  unschedule                 remove them
  cleanup [--dry-run]        delete temp files, old contact sheets, voices of archived episodes (tick runs it weekly)
  replies | analytics | seed | login | telegram-id | dashboard`;

function runId(args: string[]): string {
  const { fresh, topic } = parseRunArgs(args);
  const id = fresh ? newRunId() : currentRunId();
  if (topic) {
    const run = store.runState(id);
    if (run.done.includes("strategy")) throw new Error(`Run ${id} already picked its topic: add --new to start another run with "${topic}"`);
    run.requestedTopic = topic;
    run.save();
  }
  return id;
}

/** Stats snapshots, day-3 verdicts and what follows them (remix, lesson). */
async function checkStats(): Promise<void> {
  const lines = await analytics.snapshotAll({
    store,
    yt: youtube.hasKey() ? youtube : null,
    analytics: analytics.analyticsFromEnv(store.dataDir),
    now: () => new Date(),
  });
  for (const { episode, verdict } of analytics.judgeAll(store, new Date())) lines.push(`analytics: ${analytics.verdictLine(episode, verdict)}`);
  lines.push(...(await feedback.followUp()));
  for (const line of lines) console.log(line);
  if (!lines.length) console.log("analytics: no stats due");
}

/** Reply drafts for new comments on my last 7 videos, and posting the ones I approved. */
async function checkReplies(): Promise<void> {
  const auth = createAuth({ clientId: process.env.YT_CLIENT_ID, clientSecret: process.env.YT_CLIENT_SECRET, dataDir: store.dataDir });
  const loggedIn = !!process.env.YT_CLIENT_ID && !!process.env.YT_CLIENT_SECRET && auth.loggedIn();
  const comments = loggedIn || youtube.hasKey() ? createComments({ apiKey: () => process.env.YT_API_KEY, accessToken: loggedIn ? () => auth.accessToken() : null }) : null;
  const lines = await replies.draftReplies({ store, comments, ask, now: () => new Date() });
  // Only drafts I approved are posted (or every draft when reply.autoPost is true); posting needs the login.
  lines.push(...(await replies.postReplies({ store, comments: loggedIn ? comments : null, now: () => new Date() })));
  for (const line of lines) console.log(line);
  if (!lines.length) console.log("replies: nothing to check");
}

/** Tick resumes runs that are past the cover (or asked to retry), not published, and not rejected. */
function resumable(run: Run): boolean {
  const status = approval.approvalOf(run)?.status;
  if (status === "rejected" || run.done.includes("publish")) return false;
  return run.done.includes("cover") || status === "retry";
}

function runCleanup(dryRun: boolean): void {
  const cfg = store.cfg();
  const archived = new Set(store.posted.get().flatMap((p) => (p.archive && existsSync(p.archive) ? [p.episode] : [])));
  const { lines, bytes } = cleanup(defaultRoots(ROOT, store.dataDir, cfg.video.project, cfg.archive.root), archived, Date.now(), dryRun);
  for (const l of lines) console.log(l);
  console.log(`cleanup: ${lines.length ? `${dryRun ? "would free" : "freed"} ${(bytes / 1e6).toFixed(1)} MB` : "nothing to delete"}`);
  if (!dryRun) writeJSON(join(store.dataDir, "cleanup.json"), { at: new Date().toISOString(), freedBytes: bytes });
}

async function main([command, ...args]: string[]): Promise<void> {
  const envFile = join(ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  switch (command) {
    case "status":
      console.log(statusText(store, process.env));
      return;
    case "plan": {
      const run = await runPipeline(PLAN, runId(args), deps);
      console.log(planReport(run));
      return;
    }
    case "run":
      await runPipeline(PIPE, runId(args), deps);
      return;
    case "step": {
      const name = args[0];
      if (!name || !agents.has(name))
        throw new Error(
          PIPE.includes(name ?? "")
            ? `The "${name}" agent isn't built yet (see backlog.md)`
            : `Usage: step <name>, where <name> is one of: ${[...new Set([...agents.keys(), ...PIPE])].join(", ")}`,
        );
      await runStep(name, currentRunId(), deps);
      return;
    }
    case "seed": {
      // Refresh my channel's Shorts first when YouTube is available, then record them as made.
      if (youtube.hasKey()) await research.measureMyChannel({ store, yt: youtube });
      else console.log("No YT_API_KEY: using the saved channel-stats.json");
      console.log(`Added ${strategy.seedMadeTopics(store)} of my Shorts to the content map as made.`);
      return;
    }
    case "tick": {
      // 1. My decisions from Telegram.
      const tg = telegramFromEnv();
      if (tg.configured()) {
        try {
          for (const line of await processUpdates(store, tg, new Date())) console.log(line);
        } catch (e) {
          console.log(`telegram: ${e instanceof Error ? e.message : e}`);
        }
      } else console.log("Telegram isn't set up: approve with `approve <eNN>`");
      // 2. Resume runs from the last 3 days that are past the cover but not published, up to the last built step.
      const missing = PIPE.findIndex((s) => !agents.has(s));
      const steps = missing < 0 ? PIPE : PIPE.slice(0, missing);
      for (const run of recentRuns(store, store.today(), 3).toReversed())
        if (resumable(run) && steps.some((s) => !run.done.includes(s))) await runPipeline(steps, run.date, deps);
      // 3. Stats of my posted videos that are due, verdicts and follow-ups.
      await checkStats();
      // 4. Reply drafts for new comments.
      await checkReplies();
      // 5. Weekly cleanup.
      const marker = join(store.dataDir, "cleanup.json");
      const lastCleanup = (readJSON(marker, {}) as { at?: string }).at;
      if (cleanupDue(lastCleanup, Date.now())) runCleanup(false);
      return;
    }
    case "cleanup":
      runCleanup(args.includes("--dry-run"));
      return;
    case "replies":
      await checkReplies();
      return;
    case "analytics":
      await checkStats();
      return;
    case "approve": {
      const episode = args[0];
      if (!episode || !/^e\d{2,}$/.test(episode)) throw new Error("Usage: approve <eNN>, e.g. approve e01");
      console.log(approveLocally(store, episode, "cli", new Date()));
      return;
    }
    case "draft": {
      // Upload an approved episode as a private draft (no publish time). Approving it is a separate, explicit step.
      const ep = args[0] ?? "";
      if (!/^e\d{2,}$/.test(ep)) throw new Error("Usage: draft <eNN>");
      const uploader = publish.uploaderFromEnv(store.dataDir);
      if (!uploader) throw new Error("YouTube login missing: run `npx tsx src/cli.ts login` (needs YT_CLIENT_ID and YT_CLIENT_SECRET in .env)");
      for (const line of await uploadDraft(store, ep, uploader, new Date())) console.log(line);
      return;
    }
    case "posted": {
      const [episode, link] = args;
      if (!episode || !/^e\d{2,}$/.test(episode) || !link) throw new Error("Usage: posted <eNN> <youtube link or id>");
      console.log(publish.recordPosted(store, episode, link));
      return;
    }
    case "login": {
      const token = await login({ clientId: process.env.YT_CLIENT_ID, clientSecret: process.env.YT_CLIENT_SECRET, dataDir: store.dataDir });
      console.log(`Signed in to YouTube (${token.scope.split(" ").length} permissions). Token saved to data/youtube-token.json`);
      return;
    }
    case "dashboard": {
      // --port <n> when 4777 is taken by another app.
      const i = args.indexOf("--port");
      const port = i >= 0 ? Number(args[i + 1]) : PORT;
      if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("--port needs a number from 1024 to 65535, e.g. --port 4788");
      await serve({ store, root: ROOT, env: process.env }, port);
      const url = `http://127.0.0.1:${port}`;
      console.log(`Dashboard: ${url} (local only; Ctrl+C to stop)`);
      if (process.env.NO_OPEN !== "1") openBrowser(url);
      return;
    }
    case "telegram-id": {
      const tg = telegramFromEnv();
      if (!process.env.TELEGRAM_BOT_TOKEN) throw new Error("Add TELEGRAM_BOT_TOKEN to .env first (from @BotFather)");
      const chats = await tg.chats();
      if (!chats.length) console.log("No messages yet: send your bot any message on Telegram, then run this again.");
      for (const c of chats) console.log(`TELEGRAM_CHAT_ID=${c.id}   (${c.name})`);
      if (process.env.TELEGRAM_CHAT_ID) console.log(`.env has TELEGRAM_CHAT_ID=${process.env.TELEGRAM_CHAT_ID}`);
      return;
    }
    case "schedule":
    case "unschedule": {
      const cfg = store.cfg();
      const plan = { root: ROOT, node: process.execPath, runAt: cfg.ops.runAt, tickMinutes: cfg.ops.tickMinutes, log: join(store.dataDir, "agent.log") };
      if (command === "unschedule") return void console.log(removeJobs(ROOT).join("\n"));
      if (args.includes("--print")) return void console.log(describeJobs(plan));
      console.log(installJobs(plan).join("\n"));
      console.log(`Daily run at ${plan.runAt} (this computer's clock), tick every ${plan.tickMinutes} min, log: ${plan.log}`);
      return;
    }
    case undefined:
    case "help":
    case "--help":
      console.log(HELP);
      return;
    default: {
      const story = LATER.get(command);
      throw new Error(story ? `"${command}" isn't built yet (story ${story})` : `Unknown command "${command}"\n${HELP}`);
    }
  }
}

try {
  await main(process.argv.slice(2));
} catch (e) {
  const text = e instanceof Error ? e.message : String(e);
  console.error(text);
  process.exitCode = 1;
  // Scheduled commands run unattended: say so on the phone too.
  const command = process.argv[2];
  if (command === "tick" || command === "run" || command === "plan") {
    const tg = telegramFromEnv();
    if (tg.configured()) {
      await tg.notify(`Shorts Agent "${command}" failed:
${text.slice(0, 400)}
Fix it, then: npx tsx src/cli.ts ${command}`).catch(() => {});
    }
  }
}
