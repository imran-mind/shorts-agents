// Command router; owns the pipeline order.
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as cover from "./agents/cover.ts";
import * as factcheck from "./agents/factcheck.ts";
import * as framecheck from "./agents/framecheck.ts";
import * as hello from "./agents/hello.ts";
import * as hooks from "./agents/hooks.ts";
import * as research from "./agents/research.ts";
import * as script from "./agents/script.ts";
import * as strategy from "./agents/strategy.ts";
import * as style from "./agents/style.ts";
import * as video from "./agents/video.ts";
import { currentRunId, newRunId, ROOT, store } from "./lib/store.ts";
import { telegramFromEnv } from "./lib/telegram.ts";
import { youtube } from "./lib/youtube.ts";
import { runPipeline, runStep, type Agent, type PipelineDeps } from "./pipeline.ts";
import { planReport, statusText } from "./status.ts";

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
const LATER = new Map([
  ["tick", "S5.5"],
  ["approve", "S5.5"],
  ["replies", "S7.5"],
  ["analytics", "S7.1"],
  ["posted", "S6.4"],
  ["login", "S6.1"],
  ["dashboard", "S8.1"],
  ["schedule", "S9.1"],
]);

const HELP = `Usage: npx tsx src/cli.ts <command>
  status                     what's connected, last run log
  plan [--new]               research to fact-checked script, no video
  run [--new]                full pipeline; resumes from the last finished step
  step <name>                re-run one agent on today's run
  tick                       publish approved, replies, analytics (every 30 min)
  approve <eNN>              approve without Telegram
  posted <eNN> <youtubeId>   record a manual upload
  replies | analytics | seed | login | telegram-id | dashboard | schedule`;

function runId(args: string[]): string {
  const unknown = args.find((a) => a !== "--new");
  if (unknown) throw new Error(`Unknown option "${unknown}": only --new is allowed here`);
  return args.includes("--new") ? newRunId() : currentRunId();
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
    case "telegram-id": {
      const tg = telegramFromEnv();
      if (!process.env.TELEGRAM_BOT_TOKEN) throw new Error("Add TELEGRAM_BOT_TOKEN to .env first (from @BotFather)");
      const chats = await tg.chats();
      if (!chats.length) console.log("No messages yet: send your bot any message on Telegram, then run this again.");
      for (const c of chats) console.log(`TELEGRAM_CHAT_ID=${c.id}   (${c.name})`);
      if (process.env.TELEGRAM_CHAT_ID) console.log(`.env has TELEGRAM_CHAT_ID=${process.env.TELEGRAM_CHAT_ID}`);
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
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
