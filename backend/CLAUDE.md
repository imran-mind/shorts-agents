# backend/CLAUDE.md

The backend: the pipeline, the agents, every outside call (Claude, YouTube, Telegram, Google TTS), the scheduler,
the video engine and the JSON API the dashboard uses. Read the root `CLAUDE.md` first (shared rules, how to work),
then `../architecture.md` (how the pieces fit) and `../tech-stack.md` (which tool for what).

## Commands (run in `backend/`)

```bash
npx tsx src/cli.ts status            # what's connected, last run log
npx tsx src/cli.ts plan              # research → hooks → strategy → script → factcheck → safety → style (no video)
npx tsx src/cli.ts run               # full pipeline; resumes from the last finished step
npx tsx src/cli.ts run --new         # start a fresh run today (--writer gemini:gemini-3.5-flash-lite: E23, the AI for this video)
npx tsx src/cli.ts step <name>       # re-run one agent on today's run
npx tsx src/cli.ts tick              # publish approved, analytics (every 30 min)
npx tsx src/cli.ts approve <eNN>     # approve without Telegram
npx tsx src/cli.ts record --upload <id> --lang hi  # E32: a Recording Studio upload (recordings/incoming/<id>/) → a video over that voice
npx tsx src/cli.ts relayout <eNN> desktop  # S22.7: a waiting video in the other layout (same script and voice; re-rendered, asked again)
npx tsx src/cli.ts draft <eNN>       # upload an approved episode as a private YouTube video (no publish time)
npx tsx src/cli.ts login             # YouTube OAuth, saves refresh token to data/ (with users it moves into MongoDB, sealed: S19.5)
npx tsx src/cli.ts telegram-id       # prints TELEGRAM_CHAT_ID after you message the bot
npx tsx src/cli.ts quota list        # E24: every user's videos today and limit; quota set --email <e> --limit <n|default|unlimited>, quota reset --email <e>, quota default <n|none>
npx tsx src/cli.ts timings           # S41.1: time per step and sub-step over the last 20 runs, critical path ★ (--run <id>, --json, --check = S41.8 targets)
npx tsx src/cli.ts check-keys        # E17: one cheap call per saved key, a line each with what to fix (Check my keys)
npx tsx src/cli.ts dashboard         # the JSON API on http://127.0.0.1:4788 (--port to change); the UI is ../frontend
npx tsx src/cli.ts schedule          # install the 30-min tick (--print to preview); unschedule removes
npx tsx src/cli.ts autorun           # a scheduled day's videos now (--date YYYY-MM-DD)
npx tsx src/cli.ts cleanup           # temp files, old sheets, archived voices (--dry-run)
npx tsx src/cli.ts mail-test <email> # one test email (SMTP_USER + SMTP_PASS: the dashboard's login codes)
npx tsx src/cli.ts db sync           # MongoDB: copy the profile (first time) and every video in; db export writes the profile back
npm test                             # node:test unit + API tests (MONGODB_TEST_URI=mongodb://127.0.0.1:27017 adds the database tests)
npx tsc --noEmit                     # type check; must be clean before finishing a task
```

Video engine (its own package in `video/`):
```bash
cd video && npm install
# Kokoro needs Python 3.10–3.12. Windows: no system espeak-ng needed (misaki ships espeakng-loader).
# macOS: brew install espeak-ng · Linux: apt install espeak-ng
py -3.12 -m venv tts/.venv                       # macOS/Linux: python3 -m venv tts/.venv
tts/.venv/Scripts/python -m pip install torch --index-url https://download.pytorch.org/whl/cpu   # macOS/Linux: tts/.venv/bin/python
tts/.venv/Scripts/python -m pip install "kokoro>=0.9.4" soundfile "misaki[en]"
tts/.venv/Scripts/python tts/voice.py <eNN>      # voice WAV + word timings (Kokoro)
# add --engine google --voice en-IN-Chirp3-HD-Fenrir for Google (needs GOOGLE_TTS_API_KEY in the environment)
# E18: --engine fish --voice <clone id> --model s3-pro-free --lang en-IN (FISH_AUDIO_API_KEY), --engine sarvam --voice <id> --lang hi-IN (SARVAM_API_KEY)
# S41.4: cloud voices fetch --parallel 4 lines at once; every line's audio is cached in tts/.cache (--no-cache to make all again)
npx remotion studio                              # preview episodes and the scene galleries
node scripts/sheet.mjs <eNN>                     # contact sheet to out/review/<eNN>.jpg
node scripts/render.mjs <eNN>                    # render MP4 to video/out/
```

## Layout

```
src/
  cli.ts                 # command router; owns the pipeline order
  pipeline.ts            # runs a run's steps as a graph (S41.3: lib/nodes.ts, up to MAX_PARALLEL at once), resume, step timing, failure handling, notifications
  tick.ts                # the 30-min job: Telegram decisions, publish, analytics; approve/reject locally
  autorun.ts             # a scheduled day: its ideas (data/ideas.json) up to ops.maxPerDay, else an AI pick
  agents/                # one file per agent, exporting run(state): Promise<void>
    research.ts hooks.ts strategy.ts script.ts factcheck.ts safety.ts review.ts style.ts transcribe.ts specs.ts specreview.ts
    video.ts framecheck.ts cover.ts approval.ts publish.ts draft.ts relayout.ts
    analytics.ts feedback.ts edit.ts
  lib/
    llm.ts               # the ONLY module that spawns `claude`; streams its tool calls to Live logs; ask() goes to OpenAI when the user picked it (E16)
    openai.ts            # E16: the text steps on the OpenAI Responses API (fetch): JSON schema, web search, cost from tokens
    gemini.ts            # E21: the text steps on Gemini generateContent (fetch): JSON schema, Google Search, cost from tokens
    safety.ts            # E28 (issue #26): similarity to the creator's videos, the safety verdict + fixes, disclosure, channel health (guidance only)
    templates.ts         # E23 (issue #23): config/templates.yml: categories + versioned video templates, the run snapshot, precedence, the script prompt's style block
    looks.ts             # E43: the AI faceless story's looks and their prompt suffixes, MOCK_IMAGE_GEN (no imports)
    storyboard.ts        # E43: one picture prompt per scene on the fact-checked lines, checked in code (no writing, digits, repeats)
    images.ts            # E43: the ONLY module that calls fal.ai; mock PNGs for $0; files in video/public/images/<eNN>-NN.*
    faceless.ts          # E43: the AI faceless story's plan: build, check, redraw after an edit
    features.ts          # E21: config/features.yml: load + validate, pick/resolve (never a turned-off model), syncSaved, publicFeatures
    ratelimit.ts         # #24: per-address sliding-window limits (all requests, writes, sign-in); 429 + Retry-After
    seclog.ts            # #24: security events as JSON lines (masked emails; never codes, tokens or keys); publicError()
    events.ts            # #22: trackEvent() + CATALOG: New Relic custom events by fetch (off without keys; never PII or user content)
    pipelineEvents.ts    # #22: a run's stage, outcome and cost events
    gadget.ts            # E38 (issue #89): the 3D Gadget Showcase: gadget input, specs with sources, featured specs, units read aloud, spec ↔ line, the ProductShot/SpecGrid plan
    overrides.ts         # E37 (issue #84): the owner's per-user model overrides: withOverrides (store.cfg()), resolveUserModels, the job's allow list
    checkpoint.ts        # E33 (issue #45): per-step checkpoints (files + checksums, error kinds), the resume plan, applyRetry
    downloadpack.ts      # E34 (issue #46): platform limits, upload text from the video's metadata, file names, signed links, metadata.txt, a streaming ZIP
    live.ts              # live(): what a step is doing right now, for Live logs (not saved)
    nodes.ts             # S41.3 (issue #94): the pipeline as a graph: each step's needs (NEEDS), ready steps, MAX_PARALLEL, REDO_WHEN (no imports)
    early.ts             # S41.2 (issue #94): work started beside a slower step (safety during the fact check, cover text during the video), picked up by key
    store.ts             # JSON read/write, run files, collections (the only data access layer)
    db.ts                # MongoDB (the ONLY module that imports `mongodb`): users, profiles, videos
    persist.ts           # attaches MongoDB to the store at start-up (MONGODB_URI set); db sync / export
    videos.ts            # a run → its `videos` document (paths, status, cost)
    prompts.ts           # loads prompts/*.md and fills {{vars}}
    youtube.ts oauth.ts  # Data API, OAuth, upload, Analytics API; the refresh token: sealed in MongoDB (`YT_TOKEN`, a job's SHORTS_YT_TOKEN), else data/youtube-token.json
    telegram.ts          # send video, buttons, read updates (persisted offset)
    archive.ts           # copy masters + metadata to ../archive/<year>/<slug>/
    schemas.ts           # Zod schemas for every Claude output and every stored file
    settings.ts          # dashboard-editable settings: input schemas + apply functions
    recording.ts         # E32 (issue #16): Recording Studio: upload limits and types, the media check, the transcript → episode lines + timing
    transcribe.ts        # E32: the ONLY module that calls a transcription service (OpenAI whisper-1, word timestamps, fetch + FormData)
    editing.ts           # E31 (issue #15): the editing styles (pacing, punch-ins, hook, captions) and caption styles as data (no imports; the video engine reads it too)
    layouts.ts           # E22: the video layouts (reel 9:16, desktop 16:9): size, safe areas, captions, art scale, motion (no imports; the video engine reads it too)
    mail.ts              # SMTP over node:tls (Gmail + app password): sends the login codes
    auth.ts              # login with an email code: code/session rules, AuthStore (MongoDB in db.ts, memory in tests)
    users.ts             # several users (E14): email → user, a store and data folder per user, job env, the job limit
    secrets.ts           # each user's own keys (YouTube app, Claude, OpenAI, Telegram, Google voice, Fish Audio, Sarvam), AES-256-GCM with SECRETS_KEY
    keycheck.ts          # E17: Check my keys: one cheap read per key, plain advice, never a key's value
    voices.ts            # E18: voice engines, Fish models, clone providers, their key names (no imports)
    clonescripts.ts      # S18.7: the recording languages (CLONE_LANGUAGES: en-IN, hi-IN in Devanagari), the paragraph, reading time and tips for each; #87: migrateClones, cloneFor (no imports)
    voiceclone.ts        # E18: the ONLY module that calls Fish Audio / Sarvam cloning: clone a WAV, delete a clone
    voicepreview.ts      # S18.6: a voice sample (one sentence) from Google, Fish (clone) or Sarvam (built-in or clone), as a WAV in memory
    wav.ts               # E18: read, check and slice a 16-bit mono PCM WAV
    ytconnect.ts         # Connect YouTube in the browser: web OAuth, the user's own channel (mine=true)
  api/                   # the HTTP API for the dashboard (JSON only; no HTML)
    server.ts            # node:http routes, security checks, jobs
    state.ts             # GET /api/state: what the pages show
    drafts.ts            # GET /api/drafts: finished videos by day
    types.ts             # THE CONTRACT: request/response types, imported by ../frontend as types only
prompts/                 # one .md per agent; edited far more than code
video/                   # Remotion project (own package.json): scenes, episodes, voice, render
test/                    # node:test unit + API tests (LLM calls mocked); fixture-server.ts = the API on fixture data for ../frontend/e2e (npm run fixture)
config.json              # channel profile + settings (committed, no secrets)
.env                     # secrets (never committed); .env.example is committed
data/                    # runtime state, git-ignored
```

The masters archive stays at the repository root (`../archive`, a Google Drive synced folder): `archive.root` in `config.json`.

## Architecture rules

1. **One run file per run.** `data/runs/<YYYY-MM-DD>[-n].json` holds `{ date, done: string[], current, failed, log: string[], costUsd, costs, timing, ...step outputs }`. Each step reads what it needs from it and writes its outputs back. The API reads the same file.
2. **Steps are resumable and idempotent.** The pipeline skips steps in `done`. Any step can be re-run alone with `step <name>`. A step must be safe to run twice (no duplicate uploads, no duplicate hook-bank entries).
3. **Save after every step.** Set `running`/`current` before (S41.3: several steps can run at once; each writes only its own keys and never assumes it runs alone), push to `done` after, record `failed` + a log line on error, then stop and notify (Telegram) instead of continuing.
4. **All Claude calls go through `lib/llm.ts`.**
   - `ask<T>(prompt, schema, opts)`: no tools, returns `structured_output` validated against the schema. Flags: `-p --output-format stream-json --verbose --json-schema <schema> --model <model> --no-session-persistence --strict-mcp-config`.
   - `work(prompt, { cwd, allowedTools, model })`: agentic call with file tools, used for the video build, frame check and edits. Always pass the episode's rules from `lib/episodefiles.ts` `jobTools()` (E17): path-scoped `--allowedTools` (reads inside `video/src`, edits only to that episode's plan and script, the scene library only for the owner) and `--disallowedTools` for every other episode. Never `acceptEdits` (it would allow any edit in the folder), never a bare `Read`/`Edit` (a bare `Read` reaches `backend/.env`), never `bypassPermissions`. `claude` gets only `claudeEnv()`: the system basics and the Claude key, never `SECRETS_KEY`, `MONGODB_URI` or `SMTP_*`. Each episode's script is `video/src/scripts/<id>.json` (read and write it with `readScript`/`writeScript`).
   - Log `total_cost_usd` and duration for every call into the run file.
   - E23: `ask()` retries a transient failure (429, 5xx, overloaded, network; `isTransient`) after 2 s and 6 s, then tries the providers in `ai.writer.fallback` (features.yml) that are on and have a key. Pass the whole `usage` to `state.addCost(usd, ms, step, usage)` so the cost line keeps the model and the fallback flag. A video's own writer (`run.writer`, Create → "Write with") is pinned around each step by `pipeline.ts`; never read the profile's writer directly in an agent.
   - Both stream (`stream-json`): every tool call Claude makes shows in Live logs as it happens (`describeTool`), with a start line, a heartbeat while it thinks and a done line with cost. Give each call a short `label` ("writing the script"). Steps narrate their own non-Claude work (YouTube lookups) with `live()` from `lib/live.ts`: terminal only, never the run file's log, which `state.note()` keeps short.
   - Models come from `config.models` (`text: "haiku"`, `video: "sonnet"`) and `config.llm`, always through `pick()` in `lib/features.ts` (E21): a model turned off in `config/features.yml` is never called. Models, prices and defaults live only in that file; don't hard-code model names or prices elsewhere.
5. **Every Claude output has a Zod schema** in `lib/schemas.ts`, sent as JSON schema and re-validated with `schema.parse()` on return. Never parse free text.
6. **Prompts live in `prompts/*.md`** with `{{variable}}` placeholders, never inline in code. Keep the channel profile (`config.channel`, `niche`, `audience`, `description`) in every prompt that writes content.
7. **Collections** (in `data/`): `hook-bank.json`, `content-map.json`, `lessons.json`, `posted.json`, `channel-stats.json`, `discovered-channels.json`, `telegram-offset.json`, `ideas.json`. Read and write them only through `lib/store.ts`. Profile + settings come from `store.cfg()` and change only through `await store.updateConfig()`: MongoDB when `MONGODB_URI` is set (`lib/persist.ts`), else `config.json`. Every CLI command opens the store first and closes it at the end.
8. **Secrets only in `.env`**: `YT_API_KEY`, `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `GOOGLE_TTS_API_KEY`, `FISH_AUDIO_API_KEY`, `SARVAM_API_KEY`, `MONGODB_URI` (can hold a password: show only `safeHost()`), `SMTP_PASS` (the Gmail app password for login codes). Every integration has a fallback when its key is missing (skip with a log line, or a manual path), so the pipeline never crashes for a missing optional key.
9. **The API never calls YouTube.** The tick job saves stats snapshots; the API reads local data only.
10. **The API contract is `src/api/types.ts`.** A new or changed route updates that file, `server.ts`, `test/contract.test.ts` / `test/dashboard.test.ts`, and the frontend client in the same change. `types.ts` has no imports.
11. **The feature config decides what's offered (E21).** Read providers, models, prices, `keys.mode` and section flags only through `lib/features.ts`. A new section's routes go in `routeSection()` (404 when hidden); a new choice goes through `disabledChoice()` on writes and `resolve()` on use. The unit tests run with the config fully open (`test/setup.ts`); test the real file by passing `loadFeatures()` in or with `setFeatures()`.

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

- **Research (S40.1)** reads only the user's own channel (their normal: the median of their last `research.lastN` Shorts) and their genre; it never searches YouTube, reads other channels or collects outliers. Older runs keep `run.outliers` for display.
- **Web research brief (S40.2)**: the research step's one web call (`prompts/research.md`, ≤ `research.web.maxSearches` in features.yml) becomes `run.research`, cleaned in `lib/brief.ts` (every fact keeps an https source; social and video sites never count; sources ranked by tier; dated facts marked; < 3 facts = low confidence, the script stays general). No topic asked → trend mode picks one from fresh news in the genre. Strategy, hooks (the brief's angles) and the fact check read it through `briefOf()`; a run without one works as before.
- **Genre**: worked out from the user's own channel (`agents/genre.ts`: profile + their own Short titles, or the profile alone, cached per user in `data/genre.json`, rebuilt when the profile changes or weekly, not on every new upload); saved on the run as `run.genre`.
- **Script**: length from `script.targetSeconds` (10–170 s, picked in the dashboard): `scriptShape()` derives words (± 10% of seconds × `wordsPerSecond[language]`: English 2.6, Hinglish 3.2), lines (seconds/5 to seconds/3.5, at least 3) and the twist line (~60% in); 55 s = 11–16 lines, 129–157 words. Language from `language` (english, or hinglish in Roman script); the script step pins both on the run (`run.settings`) so later steps and edits match. Line 0 is the hook (claim + a question the Short answers). Strategy sets a `takeaway` (one complete idea); the script resolves the opening problem and its last line states that takeaway as a complete sentence ending with a full stop (checked in code; the plan ends on the `Takeaway` scene). No loop ending, cliffhanger or call to action. One line = one scene. Never claim more than the sources support.
- **Fact check**: every claim checked: against the research brief's facts and sources first (S40.2), on the web for the rest. `major` = false, unsupported, misleading, or any wrong number/date. Major → rewrite only the flagged lines, max `script.maxRewrites` (2), then fail the run.
- **AI faceless story (E43)**: the `ai-faceless-story` template (`visual.style: ai_faceless_story`). The style step pins `run.visualStyle` from `video.visualStyle` (no `FAL_KEY` and no `MOCK_IMAGE_GEN`: a rotating style, with a note). The video step writes a storyboard and draws the pictures beside the voice: one per line, at most 12. `plans/<id>.json` is then a `facelessPlanSchema` (has `template`), rendered by `video/src/FacelessStory.tsx`; frame check and edit use their own prompts (`*-faceless.md`). Picture cost is the `images` step in `costs`, not AI writer spend. In platform mode every user's pictures are on the site's `FAL_KEY`. While the fact check runs, `startEarlyVoice()` speaks the lines into the voice cache, with the free Kokoro voice only (a paid voice waits for the final words).
- **Lessons** are mandatory constraints for strategy and script prompts.
- **Hit** ≥ 3×, **flop** ≤ 0.5× of my median at day 3 (`analytics.*`). Hit → 3 remix hooks + content-map entry `remix`. Flop → exactly one specific, testable lesson.
- **Episode IDs** are `e01`, `e02`, … and never reused. Slugs are kebab-case, 2–3 words.
- **Publishing**: one video per scheduled slot from `publish.schedule`; never before `publish.notBefore`. Until the YouTube API audit passes (`publish.auditPassed: false`), create an upload pack in `archive/.../upload-pack.txt`, upload a private copy (no publish time) when logged in, and notify instead of scheduling with `videos.insert`.

## Backend safety rules (with the shared ones in the root CLAUDE.md)

- **Never publish without approval** when `publish.requireApproval` is true. Approval comes only from the owner's Telegram chat ID, the `approve` command, or the dashboard.
- **Never read or post YouTube comments** (S19.6): the app asks only for `youtube.upload`, `youtube.readonly` and `yt-analytics.readonly`. A wider scope needs Google's verification again.
- **Telegram**: accept updates only from `TELEGRAM_CHAT_ID`; persist the update offset to `data/telegram-offset.json`.
- **YouTube quota**: cache research results for the day; avoid repeated `search.list` calls (expensive). Respect the default 10,000 units/day.
- **Browser research** (if used): reject cookie dialogs, never sign in, read only public pages.
- **Daily video quota (E24)**: a new run is a new video and counts (`lib/quota.ts`); anything that starts a new run must go through `cli.ts` `runId`/`makeVideo` (the job's `checkDailyLimit` is the last word) and the API checks `quotaExceeded(quotaOf(c))` first (429 `DAILY_QUOTA_EXCEEDED`). Re-renders, edits and retries reuse the run and never count. `/api/admin/*` is the owner's only (403).
- **Several users (E14)**: inside `routes()` use the request's `c.store`/`c.env`, never `deps.store`; jobs go through `start(c, …)` (the user's folder, keys and the one-video limit; E17: a video that can't start yet waits in the line, `drain()` starts it); `/media` stays limited to the user's files; app keys and the CLI's `login` are the owner's only; a user's job never gets the owner's Telegram keys. **E16:** with login on, every user, the owner too, runs only on their own saved keys (`/api/connections/keys`: YouTube app, Claude, OpenAI, Telegram; E18: the Google, Fish Audio or Sarvam voice key is saved from Profile → Audio settings (else Kokoro); the owner's `.env` ones are copied in once by `importOwnerKeys`); `envFor` removes `.env`'s and sets `SHORTS_OWN_KEYS=1` (`cli.ts` then never re-adds them from `.env`), and `ask()`/`work()` stop with "Add your … API key in Set up" (`needKey`) instead of using the machine's Claude login. **Locally** (`npm run dashboard` sets `SHORTS_LOCAL=1`; `claudeLoginHere()` is false whenever `NODE_ENV=production`, as in the Docker image) Claude runs on this computer's Claude login instead: `envFor` keeps the login, `claudeEnv()` leaves the API key out and `needKey` asks for none. OpenAI still needs its key. A call made inside the API process passes `env: c.env, llm: c.store.cfg().llm`. A user is shown only the keys in `c.own`.
- **Your own voice (E18)**: `POST /api/voice/clone?provider=fish|sarvam&consent=1&lang=en-IN|hi-IN` (S18.7: the language the user read in, from `CLONE_LANGUAGES`; sent to Sarvam, its paragraph to Fish as the transcript) takes a raw `audio/wav` body (`readAudio`, ≤ 8 MB, 20–120 s), only with consent and the user's own key; the recording stays in memory and is never written or logged. Only `video.clones[provider][language] = { id, at, consentAt }` is saved (issue #87: one clone per language; `migrateClones` reads an older single clone under its language), and `/api/state` shows the dates by language only, never the id. A new clone deletes only the old one in that language at the provider; `POST /api/voice/remove[?lang=]` deletes one language (or all). A video speaks with `cloneFor(clones, videoLanguage)`: its language's clone, else the other one with a note; the run keeps `voiceClone`. `newUserConfig` never copies a clone. Provider errors are advice and never contain the key. **S18.6:** Sarvam also speaks with its own `bulbul:v4-flash` voices (`SARVAM_VOICES` in `lib/voices.ts`, by language; `video.sarvamVoice` / `sarvamHinglishVoice`, a voice id or `clone`); `POST /api/voice/preview` (JSON `VoicePreviewBody` → `audio/wav`) plays one sentence on the user's key, one at a time, kept in memory for an hour and never written; the clone's id never reaches the browser.
- **Login (E13)**: with `deps.auth` set (MongoDB + SMTP), every route except `/api/auth/*` needs a session: a new route goes in `routes()` in `server.ts`, behind the check, never in `authRoutes()` unless it is part of signing in. Never store, log or return a code or session token in plain text (hashes only); never put the SMTP password in an error.
- **Security (#24)**: the client's address is `clientIp()` (never a raw header); log security events with `secLog()`, never a code, token, key or whole email; a 500 in production shows `publicError()`; every response gets `SECURITY_HEADERS`; a new route is covered by the per-address limits automatically. `docs/security/audit-report.md` is the findings list: add to it when you find or fix one.
- **API server** binds to `127.0.0.1` only; writes need the `x-shorts-dashboard` header and an allowed Origin; full keys only for a loopback client with no proxy/tunnel headers.

- **Recording Studio (E32)**: an upload is streamed to the user's own data folder (`recordings/`), never memory, `/media` or a log; it is a new video (quota) started only through `record` (`runId`), whose steps are `RECORD_PIPE` (use `pipeOf(id)` wherever a run's steps are run); the creator's words are never rewritten or re-timed. Its files are deleted with the video.
- **Retries (E33)**: a retry reuses the run (never a new video): `/api/retry` checks finished steps' files with `resumePlan()`, applies it with `applyRetry()` and starts `run --run`; one run per video (409), at most `MAX_RETRIES`. A step that makes files lists them in `stepFiles()` so a retry can check them; the video step keeps `run.videoParts` so a retry reuses the voice and plan.
- **Download pack (E34)**: files are served only through `/api/download/file` with a link from `/api/download/link` (HMAC, 10 min, bound to the user, read from the user's own store); never put a file path in a link. Upload text lives in `run.downloadMeta`; AI text goes through `prompts/downloadmeta.md` and `fitMeta()` (the limits in `LIMITS`).
- **Events (#22)**: business and pipeline moments go through `trackEvent()` with a name and attributes from `CATALOG` in `lib/events.ts` (add new ones there and to `docs/observability/events.md`); internal ids only, never emails, prompts, scripts or keys.

## Code style

- TypeScript, ESM, Node 22. `strict: true`. No `any` in exported types.
- Small pure functions; side effects at the edges (`store`, `youtube`, `telegram`, `llm`).
- Errors: throw with a message a human can act on ("YouTube login missing: run `npx tsx src/cli.ts login`").
- Log lines are short, human, and go into `state.note()`; the dashboard shows them.
- Tests with `node:test` for anything with logic: median/outlier math, scheduling, word counts, script validation, Telegram update parsing, store resume, API routes. LLM calls are mocked in tests.

## New agent

Schema in `lib/schemas.ts` → prompt `prompts/<name>.md` → `src/agents/<name>.ts` → a test for its non-LLM logic → wire it into the pipeline (`cli.ts`) → try it with `step <name>`. The `new-agent` skill walks through it.
