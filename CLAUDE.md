# CLAUDE.md

Guidance for Claude Code working in this repository. Read `prod-vision.md` for the full product context (why, user journey, metrics, risks, phases) and `tech-stack.md` for every tool per agent. This file covers how to build it.

## What this project is

**Shorts Agent**: a local Node.js pipeline that researches, writes, fact-checks, renders and schedules one YouTube Short per run, asks the owner to approve it on Telegram, and learns from each video's day-3 results. Each "agent" is a step that calls Claude Code in headless mode (`claude -p`) and writes its result to a JSON run file.

- Product vision: `prod-vision.md`
- Mockups (8 screens): https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1
- Dashboard prototype: https://claude.ai/artifact/J7TTGgdkMxHC9UCjXg8MZL
- Build plan: https://claude.ai/artifact/5JiurSyMGqHj4FCsbG7896
- Reference implementation (read for ideas, don't copy blindly): https://github.com/Amanshakya-code/BitsLogicReelAutomation

## Current phase

**All phases built.** Phase 7 built 2026-12-04 (owner check M4 pending: a full week with only phone approvals, after `schedule`). Phase 1 done 2026-12-03. Phase 6 built 2026-12-04 (owner check pending: needs real day-3 results). Phase 5 built 2026-12-04 (owner: `login`, M3 pending; uploads wait for the API audit). Phase 4 built 2026-12-04 (phone check pending: TELEGRAM_CHAT_ID holds the bot's own ID). Phase 2 built 2026-12-04 (owner check M1 pending, S3.6). Phase 3 built 2026-12-04 (owner check M2 pending, S4.9; music waits for S0.6). Update this line when a phase is done. Only build what the current phase needs. See "Phases" at the bottom.

## Commands

```bash
npm install
npx tsx src/cli.ts status            # what's connected, last run log
npx tsx src/cli.ts plan              # research → hooks → strategy → script → factcheck (no video)
npx tsx src/cli.ts run               # full pipeline; resumes from the last finished step
npx tsx src/cli.ts run --new         # start a fresh run today
npx tsx src/cli.ts step <name>       # re-run one agent on today's run
npx tsx src/cli.ts tick              # publish approved, replies, analytics (every 30 min)
npx tsx src/cli.ts approve <eNN>     # approve without Telegram
npx tsx src/cli.ts login             # YouTube OAuth, saves refresh token to data/
npx tsx src/cli.ts telegram-id       # prints TELEGRAM_CHAT_ID after you message the bot
npx tsx src/cli.ts dashboard         # http://127.0.0.1:4777 (--port 4788 if 4777 is taken)
npx tsx src/cli.ts schedule          # install the 30-min tick (--print to preview); unschedule removes
npx tsx src/cli.ts autorun           # a scheduled day's videos now: its ideas (up to ops.maxPerDay), else an AI pick (--date YYYY-MM-DD)
npx tsx src/cli.ts cleanup           # temp files, old sheets, archived voices (--dry-run)
npm run e2e                          # dashboard end-to-end tests (Playwright)
npm test                             # node:test unit tests
npx tsc --noEmit                     # type check; must be clean before finishing a task
```

Video engine (separate package in `video/`):
```bash
cd video && npm install
# Kokoro needs Python 3.10–3.12. Windows: no system espeak-ng needed (misaki ships espeakng-loader).
# macOS: brew install espeak-ng · Linux: apt install espeak-ng
py -3.12 -m venv tts/.venv                       # macOS/Linux: python3 -m venv tts/.venv
tts/.venv/Scripts/python -m pip install torch --index-url https://download.pytorch.org/whl/cpu   # macOS/Linux: tts/.venv/bin/python
tts/.venv/Scripts/python -m pip install "kokoro>=0.9.4" soundfile "misaki[en]"
tts/.venv/Scripts/python tts/voice.py <eNN>      # voice WAV + word timings (Kokoro)
# add --engine google --voice en-IN-Chirp3-HD-Fenrir for Google (needs GOOGLE_TTS_API_KEY in the environment)
npx remotion studio                              # preview episodes and the scene galleries
node scripts/sheet.mjs <eNN>                     # contact sheet to out/review/<eNN>.jpg
node scripts/render.mjs <eNN>                    # render MP4 to video/out/
```

## Repository layout

```
src/
  cli.ts                 # command router; owns the pipeline order
  pipeline.ts            # runs steps in order, resume, failure handling, notifications
  autorun.ts             # a scheduled day: its ideas (data/ideas.json) up to ops.maxPerDay, else an AI pick; the tick starts it
  agents/                # one file per agent, exporting run(state): Promise<void>
    research.ts hooks.ts strategy.ts script.ts factcheck.ts style.ts
    video.ts framecheck.ts cover.ts approval.ts publish.ts
    replies.ts analytics.ts
  lib/
    llm.ts               # the ONLY module that spawns `claude`
    store.ts             # JSON read/write, run files, collections
    prompts.ts           # loads prompts/*.md and fills {{vars}}
    youtube.ts           # Data API, OAuth, upload, comments, Analytics API
    telegram.ts          # send video, buttons, read updates (persisted offset)
    archive.ts           # copy masters + metadata to archive/<year>/<slug>/
    schemas.ts           # JSON schemas for every Claude output
  dashboard/
    server.ts            # node:http server bound to 127.0.0.1
    drafts.ts            # Video drafts page data: finished videos by day, cost, time to make, status
    index.html           # app shell: left sidebar, breadcrumb, one <section> per page (plain HTML/SVG/JS, no framework)
    static/              # app.css, core.js (state, router), one script per page: profile, create, runs (+ terminal), drafts, analytics, comments, setup
prompts/                 # one .md per agent; edited far more than code
video/                   # Remotion project (own package.json)
  src/scenes/            # scene library: reusable animated scene components
  src/ep/                # one file per episode, composed from scenes
  src/timing/            # word timings per episode (from voice.py)
  public/voice/ public/music/
  tts/voice.py           # Kokoro TTS → WAV + word timings (Python venv in tts/.venv)
  scripts/render.mjs scripts/sheet.mjs
  out/                   # renders, covers, review/ contact sheets (git-ignored)
data/                    # runtime state, git-ignored
archive/                 # masters, inside a Google Drive synced folder; MP4/JPG git-ignored
test/                    # node:test unit tests
CLAUDE.md                # this file: how to build (rules, layout, workflow)
prod-vision.md           # what and why: product, journey, mockups, metrics, risks, phases
tech-stack.md            # which tool per agent, what not to use, config.json shape
backlog.md               # index: how to work, one row per epic with progress
backlog/                 # E<nn>-<slug>.md: one file per epic, its stories with acceptance criteria
config.json              # channel profile + settings (committed, no secrets)
.env                     # secrets (never committed); .env.example is committed
```

## Tech stack (read `tech-stack.md`)

The stack is decided and listed per agent in **`tech-stack.md`**, along with what not to use and the `config.json` shape. In short: Node 22 + TypeScript (`tsx`), `claude -p` with Zod v4 schemas, built-in `fetch`/`node:http`/`node:test`, Remotion v4 for video, Kokoro (Python) for voice, Telegram Bot API, YouTube Data + Analytics APIs.

- Read `tech-stack.md` before adding a dependency, choosing a library, or starting a new agent.
- **Never substitute or add** a tool, framework or library that isn't listed there without asking the owner first.
- If a listed tool doesn't work, stop and report it; don't switch stacks to work around it.

## Architecture rules

1. **One run file per run.** `data/runs/<YYYY-MM-DD>[-n].json` holds `{ date, done: string[], current, failed, log: string[], costUsd, ...step outputs }`. Each step reads what it needs from it and writes its outputs back. The dashboard reads the same file.
2. **Steps are resumable and idempotent.** The pipeline skips steps in `done`. Any step can be re-run alone with `step <name>`. A step must be safe to run twice (no duplicate uploads, no duplicate hook-bank entries).
3. **Save after every step.** Set `current` before, push to `done` after, record `failed` + a log line on error, then stop and notify (Telegram) instead of continuing.
4. **All Claude calls go through `lib/llm.ts`.**
   - `ask<T>(prompt, schema, opts)`: no tools, returns `structured_output` validated against the schema. Flags: `-p --output-format json --json-schema <schema> --model <model> --no-session-persistence --strict-mcp-config`.
   - `work(prompt, { cwd, allowedTools, model })`: agentic call with file tools, used for the video build, frame check and edits. Always pass an explicit `--allowedTools` list; use `--permission-mode acceptEdits`; never `bypassPermissions`.
   - Log `total_cost_usd` and duration for every call into the run file.
   - Models come from `config.models` (`text: "sonnet"`, `video: "opus"`). Don't hard-code model names elsewhere.
5. **Every Claude output has a Zod schema** in `lib/schemas.ts`, sent as JSON schema and re-validated with `schema.parse()` on return. Never parse free text.
6. **Prompts live in `prompts/*.md`** with `{{variable}}` placeholders, never inline in code. Keep the channel profile (`config.channel`, `niche`, `audience`, `description`) in every prompt that writes content.
7. **Collections** (in `data/`): `hook-bank.json`, `content-map.json`, `lessons.json`, `posted.json`, `channel-stats.json`, `discovered-channels.json`, `reply-drafts.json`, `telegram-offset.json`, `ideas.json`. Read and write them only through `lib/store.ts`.
8. **Secrets only in `.env`**: `YT_API_KEY`, `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `GOOGLE_TTS_API_KEY`. Every integration has a fallback when its key is missing (skip with a log line, or a manual path), so the pipeline never crashes for a missing optional key.
9. **The dashboard never calls YouTube.** The tick job saves stats snapshots; the dashboard reads local data only.

## Agent contract

```ts
// src/agents/<name>.ts
import type { Run } from "../lib/store";
export async function run(state: Run): Promise<void> {
  // 1. read inputs from state + collections + config
  // 2. call ask()/work() with a prompt from prompts/<name>.md and a schema
  // 3. validate / post-process in code (math never goes to the LLM)
  // 4. write outputs to state and collections
  // 5. state.note("<name>: one-line human summary")
}
```

Do numeric work in code, not in prompts: medians, multiples (views / median), hit/flop thresholds, word counts, scheduling dates.

## Key domain rules

- **Outlier** = views ≥ `research.outlierMultiple` (default 3) × that channel's median of its last `research.lastN` (default 30) Shorts. Shorts only (≤ 180 s).
- **Script**: length from `script.targetSeconds` (10–170 s, picked in the dashboard): `scriptShape()` derives words (± 10% of seconds × `wordsPerSecond[language]`: English 2.6, Hinglish 3.2), lines (seconds/5 to seconds/3.5, at least 3) and the twist line (~60% in); 55 s = 11–16 lines, 129–157 words. Language from `language` (english, or hinglish in Roman script); the script step pins both on the run (`run.settings`) so later steps and edits match. Line 0 is the hook (claim + question). The last line is a half sentence that runs back into line 0. One line = one scene. Never claim more than the sources support.
- **Fact check**: web search for every claim. `major` = false, unsupported, misleading, or any wrong number/date. Major → rewrite only the flagged lines, max `script.maxRewrites` (2), then fail the run.
- **Lessons** are mandatory constraints for strategy and script prompts.
- **Hit** ≥ 3×, **flop** ≤ 0.5× of my median at day 3 (`analytics.*`). Hit → 3 remix hooks + content-map entry `remix`. Flop → exactly one specific, testable lesson.
- **Episode IDs** are `e01`, `e02`, … and never reused. Slugs are kebab-case, 2–3 words.
- **Publishing**: one video per scheduled slot from `publish.schedule`; never before `publish.notBefore`. Until the YouTube API audit passes (`publish.auditPassed: false`), create an upload pack in `archive/.../upload-pack.txt` and notify instead of calling `videos.insert`.

## Safety rules (do not break these)

- **Never publish without approval** when `publish.requireApproval` is true. Approval comes only from my Telegram chat ID, the `approve` command, or the dashboard.
- **Never post comment replies** unless `reply.autoPost` is true. Default: drafts only.
- **Telegram**: accept updates only from `TELEGRAM_CHAT_ID`; persist the update offset to `data/telegram-offset.json`.
- **Never commit** `.env`, `data/`, tokens, or MP4/JPG files.
- **Never copy** other creators' scripts, footage, audio or thumbnails. Hooks from outliers are rewritten as generic templates.
- **YouTube quota**: cache research results for the day; avoid repeated `search.list` calls (expensive). Respect the default 10,000 units/day.
- **Browser research** (if used): reject cookie dialogs, never sign in, read only public pages.
- **Dashboard server** binds to `127.0.0.1` only. Remote access is the owner's job (tunnel + login).
- Don't add a dependency without a clear reason; prefer Node built-ins (`node:http`, `node:test`, `fetch`).

## Code style

- TypeScript, ESM, Node 22. `strict: true`. No `any` in exported types.
- Small pure functions; side effects at the edges (`store`, `youtube`, `telegram`, `llm`).
- Errors: throw with a message a human can act on ("YouTube login missing: run `npx tsx src/cli.ts login`").
- Log lines are short, human, and go into `state.note()`; the dashboard shows them.
- Tests with `node:test` for anything with logic: median/outlier math, scheduling, word counts, script validation, Telegram update parsing, store resume. LLM calls are mocked in tests.

## How to work in this repo

1. Read `prod-vision.md`, `tech-stack.md` and this file before starting a task.
2. **Work from `backlog.md` (index) and `backlog/E<nn>-*.md` (one file per epic), one story at a time**: the first `todo` story whose dependencies are `done`, unless the owner names one. Restate its acceptance criteria first; mark it `done (date)` when all are met and the owner has seen it. Build only what the story needs; if it needs something from a later story, stub it and say so.
3. For a new agent: write the schema → the prompt file → the agent → a test for its non-LLM logic → wire it into the pipeline → try it with `step <name>`.
4. Before finishing: `npx tsc --noEmit` and `npm test` pass; update `.env.example`, `config.json` defaults and the config shape in `tech-stack.md` if you added settings; update "Current phase" if a phase finished.
5. Keep prompts and schemas in sync: changing one means checking the other.
6. When unsure about product behavior, check the mockups and `prod-vision.md` first; ask the owner if they don't answer it.

## Phases

| Phase | Build | Definition of done |
|---|---|---|
| 1 · Foundations | `cli.ts`, `pipeline.ts`, `lib/llm.ts`, `lib/store.ts`, `lib/prompts.ts`, `config.json`, `.env.example`, a `hello` step | `step hello` calls Claude, gets schema-valid JSON, saves it, and a re-run resumes |
| 2 · Text pipeline | research, hooks, strategy, script, factcheck + prompts, schemas, tests | `plan` prints a fact-checked script the owner would post |
| 3 · Video engine | `video/` Remotion project: scene library, Kokoro voice + word timing, music, captions, contact sheet, render script; `video` + `framecheck` agents | Script JSON → MP4 in < 5 min, no manual steps |
| 4 · QA + approval | `cover`, `approval`, `lib/telegram.ts`, edit → re-render loop | Edit typed on the phone produces v2 and asks again |
| 5 · Publishing | `lib/youtube.ts` OAuth + upload + thumbnail, `publish`, `lib/archive.ts`, upload-pack fallback | First video scheduled (or upload pack produced) and archived |
| 6 · Feedback loop | stats snapshots, `analytics`, remix, lessons, `replies` | A flop creates a lesson that the next script follows |
| 7 · Dashboard + schedule | `dashboard/server.ts` + `index.html` (see prototype), launchd/cron install command | A full week runs with only phone approvals |
