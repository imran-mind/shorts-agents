# Tech stack

Every tool and library this project uses, per agent, and what not to use. These choices are **decided**: Claude Code must not swap a tool, add a framework or pick an alternative library without asking the owner first. If something here doesn't work, stop and report it instead of working around it with a different stack.

Related: `CLAUDE.md` (how to build), `prod-vision.md` (what and why).


## Runtime and shared code

Two packages in one repository (npm **workspaces**, built in): `backend/` (pipeline, agents, JSON API, video engine) and `frontend/` (the dashboard). Design: `architecture.md`.

| Need | Use | Notes |
|---|---|---|
| Language / runtime | **Node.js 22 LTS + TypeScript 5** (ESM, `strict`) | Run with **`tsx`**; no build step for the pipeline |
| AI calls | **Claude Code CLI, headless** (`claude -p`) | Uses the owner's Claude login, or, when `ANTHROPIC_API_KEY` is set in `backend/.env`, bills that API key (owner-approved 2026-12-05, E14). **No SDK**: the CLI reads the key from its environment. E16: every other user runs only on their own `ANTHROPIC_API_KEY` (Profile → Connections) |
| AI calls (alternative, E16) | **OpenAI Responses API** with plain `fetch` (`lib/openai.ts`) | Owner-approved 2026-12-06. Only for the text steps (`ask()`), when a user picks OpenAI. JSON schema output plus `web_search` for the fact check. The user's own `OPENAI_API_KEY`. **No SDK, no Codex CLI**: video edits and the frame check stay on Claude |
| Lean Claude calls | `ask()` passes a short role prompt with `--system-prompt`, disables tools with `--tools ""` (or lists only what the agent needs), and uses `--strict-mcp-config --no-session-persistence` | As in the reference: keeps text-agent calls to about a cent each |
| Output schemas | **Zod v4**, converted with `z.toJSONSchema()` and passed to `--json-schema` | One Zod schema = the type, the runtime validator and the JSON schema |
| HTTP calls (YouTube, Telegram) | Built-in **`fetch`**, `FormData`, `Blob` | **No** `googleapis`, `axios`, `node-telegram-bot-api` |
| Backend API | Built-in **`node:http`** (`backend/src/api/server.ts`), JSON only, 127.0.0.1:4788 | **No** Express/Fastify/Next |
| Dashboard UI (frontend) | **React 19 + React DOM**, **Vite** with **`@vitejs/plugin-react`**, TypeScript `strict`, plain CSS; hand-written path router (History API: `/`, `/login`, `/signup`, `/dashboard/<page>`, `/privacy`, `/terms`; E20) and SVG graph/charts; fonts self-hosted in `frontend/public/fonts/` (Inter, Space Grotesk, JetBrains Mono; OFL); 127.0.0.1:4789, proxying `/api` and `/media` to the backend | Owner-approved 2026-12-04 (E11). **No** router/state/UI libraries (React Router, Redux, Tailwind, MUI), no React Flow, no chart libraries |
| Landing page animation (E20) | **Framer Motion** (the `motion` package: `LazyMotion` + `m` + `domAnimation`, `MotionConfig reducedMotion="user"`) | Owner-approved 2026-12-09, for the public landing page only (`frontend/src/pages/landing/`); the dashboard keeps CSS keyframes |
| Tests | **`node:test`** + `node:assert`, run via `node --import tsx --test`, in both packages (frontend: pure helpers only) | **No** Jest/Vitest/Testing Library |
| Dashboard E2E tests | **`@playwright/test`** (dev only), `npm run e2e`, against a fixture backend (`backend/test/fixture-server.ts`) and the frontend in the installed Chrome (`channel: "chrome"`, no browser download) | Owner-approved 2026-12-04. Never runs against real `data/`, YouTube or Telegram |
| State | JSON files through `lib/store.ts`: run files and collections in `backend/data/` | SQLite only if needed (`better-sqlite3`), and only after asking |
| Database | **MongoDB** (local service now, a remote URI later) through the official **`mongodb`** driver, only in `backend/src/lib/db.ts`: users, each user's profile + settings, each user's videos with their paths. `MONGODB_URI` unset = `config.json` | Owner-approved 2026-12-05 (E12). **No** Mongoose or other ODM; Zod validates what comes back |
| Secrets | `.env` loaded with `process.loadEnvFile()` (Node built-in) | **No** `dotenv` |
| Dashboard login (E13) | **Email one-time codes**: codes sent through **Gmail SMTP** (an app password; free) by a small SMTP client on built-in **`node:tls`** (`backend/src/lib/mail.ts`); users, code hashes and session hashes in MongoDB (`auth_users`, `auth_codes`, `auth_sessions`); an `HttpOnly` session cookie | Owner-approved 2026-12-05. **No** nodemailer, Passport, JWT or auth SaaS. Off without MongoDB or SMTP settings |
| Scheduling | **launchd** (macOS), **cron** (Linux) or Task Scheduler (Windows), installed by a `schedule` command: only the tick. The tick starts `autorun` on the days and time chosen in the dashboard | A separate daily-run OS job (changing the time would need a reinstall) |
| Remote access | **cloudflared** tunnel + **Cloudflare Access** login | Owner sets this up; code only binds to 127.0.0.1 |
| Hosting (E15) | **Google Compute Engine**: one VM (e2-standard-4, Debian 12) running **Docker** (compose): the API, the 30-min tick and **Caddy** (HTTPS with Let's Encrypt, the dashboard's files, a proxy to the API on 127.0.0.1). Images in **Artifact Registry**; the production `.env` in **Secret Manager** | Owner-approved 2026-12-05. **No** Cloud Run/Kubernetes (the video engine needs a disk and minutes of CPU), no nginx |
| Video files (E15) | **Google Cloud Storage** through its JSON API with plain `fetch` (`backend/src/lib/blob.ts`), the VM's own credentials (metadata server). MongoDB keeps only `gs://` URLs; files are deleted one day after a video is done; a 30-day bucket lifecycle rule as a safety net | Owner-approved 2026-12-05. **No** `@google-cloud/storage` SDK. Off without `BLOB_BUCKET` |
| CI/CD (E15) | **GitHub Actions**: CI (typecheck, unit + MongoDB, Playwright, image build) on every push; Deploy (build → Artifact Registry → the VM over IAP SSH) after CI on `main`. Google access by **Workload Identity Federation** (no keys) | Owner-approved 2026-12-05 |

## Per agent

| Agent | Tool / library | How |
|---|---|---|
| research | **YouTube Data API v3** via `fetch` (`search.list`, `channels.list`, `playlistItems.list`, `videos.list`) | Default mode. Cache results per day (search costs 100 quota units per call). Optional `browser` mode: **`@playwright/mcp`** (pinned exact version; the reference used `0.0.86`) passed to Claude with `--mcp-config`, headless, `--isolated` |
| hooks, strategy, script, cover, replies (drafting), remix, lesson | **`ask()`** in `lib/llm.ts` → `claude -p` with **Sonnet** (`config.models.text`) + a Zod schema | No tools enabled |
| factcheck | **`ask()`** with Claude Code's built-in **`WebSearch` and `WebFetch`** tools allowed (`--allowedTools "WebSearch,WebFetch"`) | Store every source URL in the run file |
| style | Plain TypeScript | No AI |
| video (scene plan) | **`ask()`** with Sonnet returns a **scene plan** (one scene type + props + cue word per line) validated against the scene library's Zod schemas; a generic `Episode` component renders it | No hand-written TSX per episode. **`work()`** with Opus (`cwd: video/`, the episode's own path-scoped rules from `jobTools()` and no acceptEdits, E17) is used only to fix a scene or apply an edit request. It never changes the script's words |
| video engine | **Remotion v4** (`remotion`, `@remotion/cli`, `@remotion/renderer`; all `@remotion/*` packages on the **same exact version, no `^`**) | Composition 1080×1920, 30 fps. Free license applies (individual / ≤ 3 people) |
| voice | **Google Cloud Text-to-Speech** (owner-approved 2026-12-04), voice **`en-IN-Chirp3-HD-Fenrir`** (Indian-English male), REST `v1/text:synthesize` via Python `urllib` (LINEAR16, 24 kHz, `speakingRate` 1.0), key `GOOGLE_TTS_API_KEY`. Fallback and alternative: **Kokoro TTS** via the Python **`kokoro`** package (`KPipeline`, voice `af_heart`, `lang_code='a'`) + `soundfile` + `misaki[en]`; system dependency **`espeak-ng`** | Script: `video/tts/voice.py <eNN> [--engine google --voice <name>]` writes `public/voice/<eNN>.wav` and `src/timing/<eNN>.json` with **word-level start/end times**: from Kokoro's tokens (`start_ts`/`end_ts`), or for Google (Chirp gives no timestamps) from each line's pauses matched to its punctuation, words spread by length between them. Config `video.engine` / `video.voice`; without `GOOGLE_TTS_API_KEY` the episode is voiced with Kokoro `video.kokoroVoice` and the run log says so. Python venv lives in `video/tts/.venv` |
| own voice (E18) | **Fish Audio** (owner-requested 2026-12-07): clone `POST https://api.fish.audio/model` (multipart, `train_mode=fast`, private), speech `POST /v1/tts` with header `model: <video.fishModel>` (`s3-pro-free` free; `s2.1-pro`, `s3-pro` paid), key `FISH_AUDIO_API_KEY`. **Sarvam** (owner-requested): clone `POST https://api.sarvam.ai/voices/create`, speech `POST /voices/clone` (JSON, ≤ 1,000 characters a call, base64 audio), key `SARVAM_API_KEY`; S18.6: its built-in voices via `POST /text-to-speech` (model `bulbul:v4-flash`, `speaker` = a voice id, 24 kHz WAV, base64 `audios[0]`). Voice samples for every voice (`lib/voicepreview.ts`) | Cloning in `backend/src/lib/voiceclone.ts` (built-in `fetch`/`FormData`), speech in `voice.py --engine fish\|sarvam` (`urllib`). Only the voice id is stored (`video.clones`); the browser records the WAV itself (no MediaRecorder). No key or no clone → Kokoro, with a note |
| word timing fallback | **`@remotion/install-whisper-cpp`** (`transcribe` with token-level timestamps + `toCaptions`) | Only if Kokoro timestamps are missing or off |
| pronunciation | Kokoro's G2P (`pipeline.g2p()`) to check odd words; script markup `[spoken|SHOWN]` | e.g. `[G P S|GPS]`, `[nineteen eighty one|1981]` |
| music | Royalty-free tracks the owner downloads (e.g. YouTube Audio Library) into `video/public/music/<mood>/` | Picked by mood, ducked under the voice. **No AI music generation** in v1. The reference generated music procedurally (`make-audio.mjs` with a seed per episode) |
| contact sheet | A Remotion **`<eNN>-sheet` composition** freezes the episode at n evenly spaced frames (`<Freeze>`) and tiles them at ¼ scale; `npx remotion still` renders it (~5 s) | Output `video/out/review/<eNN>.jpg`. Changed 2026-12-04: Remotion's bundled ffmpeg has no `select`/`tile` filters, so the planned `npx remotion ffmpeg … tile=6x6` recipe can't work |
| framecheck | **`work()`** with Sonnet (or Opus if Sonnet misses issues), reads the contact sheet image, edits the scene file, `npx tsc --noEmit` | Max `video.maxFixRounds` rounds, then render the final MP4 |
| render | `npx remotion render` via `video/scripts/render.mjs <eNN>` | Output `video/out/<eNN>-<slug>.mp4` (H.264) |
| cover image | `npx remotion still --frame=<n>` at the middle of the chosen line | Output `video/out/<eNN>-cover.jpg` |
| approval | **Telegram Bot API** via `fetch`: `sendVideo` (≤ 50 MB) with an inline keyboard, `getUpdates`, `answerCallbackQuery`, `sendMessage` | Offset persisted in `data/telegram-offset.json`; only `TELEGRAM_CHAT_ID` accepted |
| publish | **YouTube Data API v3**: resumable `videos.insert` with `status.publishAt`, `thumbnails.set` | OAuth 2.0 desktop app, loopback redirect on `127.0.0.1`, scopes `youtube.upload`, `youtube.force-ssl`, `yt-analytics.readonly`; refresh token in `data/youtube-token.json` |
| replies | YouTube Data API `commentThreads.list`, `comments.insert` (only if `reply.autoPost`) | Drafts in `data/reply-drafts.json` |
| analytics | YouTube Data API `videos.list` (views) + **YouTube Analytics API** `reports.query` (shares, likes, subscribersGained, watch time) | Snapshots at day 1/3/7/30 |
| archive | `node:fs` copy into `archive/<year>/<eNN>-<slug>/` inside the owner's Google Drive synced folder | **No** Drive API in v1 |

## Not used (don't add)

LangChain, LlamaIndex, n8n, CrewAI or any agent framework · the Anthropic/OpenAI SDKs or API keys · other paid TTS (ElevenLabs etc.; Google TTS is the one approved exception) · stock-footage or AI image/video generators · Puppeteer/Selenium · moviepy or hand-written ffmpeg editing pipelines (Remotion does the video) · Express, Next.js, React Router, Redux, Tailwind, component libraries · Jest/Vitest · `dotenv`, `axios`, `googleapis`.

## Reference project (what it used, for context)

From https://github.com/Amanshakya-code/BitsLogicReelAutomation: plain Node.js ESM (`.mjs`), `claude -p` with `--json-schema` for every agent, `@playwright/mcp` for browser research, `fetch` for YouTube and Telegram, `node:http` + one HTML file for the dashboard, Windows Task Scheduler. Its video engine (`tech-shorts`) is private; from its commands it used **Remotion** (TSX episodes, `npx remotion still/render`), **Kokoro** voice `af_heart` with a phonemizer check, a per-episode music generator, and a contact-sheet script. We keep the same architecture, add TypeScript + Zod, and make the video engine a parameterised scene library instead of Opus writing every episode from scratch.

## config.json (shape)

```json
{
  "channel": "[CHANNEL NAME]",
  "handle": "@[HANDLE]",
  "niche": "[GENRE / NICHE]",
  "description": "[What every video does, one sentence]",
  "audience": "[Who it's for]",
  "language": "english",
  "research": { "mode": "api", "showBrowser": false, "maxPages": 14, "searches": ["..."], "channels": [], "lastN": 30, "maxSeconds": 180, "outlierMultiple": 3, "maxDiscover": 4, "recentDays": 180 },
  "script": { "targetSeconds": 55, "wordsPerSecond": { "english": 2.6, "hinglish": 3.2 }, "maxRewrites": 2 },
  "styles": [{ "name": "box-world" }, { "name": "neon" }, { "name": "chapters" }],
  "video": { "project": "./video", "engine": "google", "renderer": "remotion", "voice": "en-IN-Chirp3-HD-Fenrir", "kokoroVoice": "af_heart", "hinglishVoice": "hi-IN-Chirp3-HD-Fenrir", "fishModel": "s3-pro-free", "sarvamVoice": "shubh_en_narration", "sarvamHinglishVoice": "shubh_enhi_ads", "clones": {}, "maxFixRounds": 2 },
  "archive": { "root": "./archive" },
  "publish": { "platforms": ["youtube"], "schedule": ["Mon 19:00", "Wed 19:00", "Fri 19:00"], "timezone": "Asia/Kolkata", "notBefore": null, "requireApproval": true, "auditPassed": false, "madeForKids": false },
  "reply": { "autoPost": false, "guideKeyword": "GUIDE", "guideLink": "", "voice": "Friendly, short, a bit nerdy. Never salesy. Max 2 sentences." },
  "analytics": { "checkAfterDays": [1, 3, 7, 30], "verdictDay": 3, "normalOverLast": 10, "hitMultiple": 3, "flopMultiple": 0.5 },
  "models": { "text": "sonnet", "research": "sonnet", "video": "opus" },
  "llm": { "provider": "claude", "openaiModel": "gpt-5.4-mini" },
  "ops": { "runAt": "09:15", "tickMinutes": 30, "mode": "scheduled", "days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], "maxPerDay": 3 }
}
```

`video.engine` is `kokoro` | `google` | `fish` | `sarvam`; `video.clones` holds `{ fish?, sarvam?: { id, at, consentAt, language } }`, the cloned voice ids only (E18), with the language the user read in (`en-IN` | `hi-IN`, default `en-IN`; S18.7). `video.sarvamVoice` / `sarvamHinglishVoice` are a Sarvam `bulbul:v4-flash` voice id for that language or `clone` (S18.6).

`language` (english | hinglish) and `script.targetSeconds` (10, 15, 20, 30, 45, 55, 60, 75, 90, 120, 150 or 170) are set from the dashboard's profile card (`POST /api/settings`) and apply to the next new run; word and line limits come from `scriptShape(targetSeconds, wordsPerSecond[language])` (measured: en-IN Fenrir 2.6, hi-IN Fenrir 3.2 words/s). Hinglish videos are written in Roman script and voiced with `video.hinglishVoice`.

Login settings in `backend/.env` (E13, E17): `AUTH_ALLOWED_EMAILS` (empty = anyone can sign up), `AUTH_NEW_USERS_PER_DAY` (default 50 new accounts a day) and `AUTH_CODES_PER_DAY` (default 400 login codes a day, under Gmail's ~500 sending limit); the caps are counted in MongoDB (`auth_counts`, UTC days). `USER_DAILY_VIDEOS` (default 3, 0 = none) caps new videos per user per day; the owner has no limit.

Optional: `"limits": { "dailyUsd": 5 }` stops the pipeline before the video step once today's Claude spend (all of today's runs) reaches the limit, and notifies. `ops` is the run mode, set on the dashboard's Create videos page: `mode` `on-demand` (videos only from Generate) or `scheduled`, where the tick starts `autorun` on `days` at or after `runAt` (the computer's own clock; a computer that slept catches up), once a day. `autorun` makes that day's ideas from `data/ideas.json` in order, up to `maxPerDay` (the rest move to the next day), or one AI-picked topic when the day has none. `AGENT_DEBUG=1` prints each Claude call's cost as it happens. `DASHBOARD_ORIGIN` (optional, `backend/.env`): the https address of the Cloudflare-Access-protected tunnel, so the dashboard's buttons work through it. `DASHBOARD_ORIGINS` (optional): the frontends allowed to call the API (default `http://127.0.0.1:4789,http://localhost:4789`; https, or http on loopback only), answered with CORS. Frontend: `API_URL` (where Vite proxies `/api` and `/media`), `VITE_API_URL` (a built frontend calling another API origin), `FRONTEND_PORT` / `API_PORT` for `npm run dashboard`. Deploy (E15): `BLOB_BUCKET` (Cloud Storage bucket for videos; unset = local files), `BLOB_ACCESS_TOKEN` (optional, off the VM), `SITE` (the public host name; the deploy derives `DASHBOARD_ORIGINS` and `YT_REDIRECT_URL` from it). Several users (E14): `OWNER_EMAIL` (the owner's login, linked to the existing data), `SECRETS_KEY` (encrypts each user's saved Telegram keys, AES-256-GCM), `YT_REDIRECT_URL` (Connect YouTube's return address, default `http://127.0.0.1:4789/api/youtube/callback`), `JOBS_PARALLEL` (videos made at once across users, default 1), `ANTHROPIC_API_KEY` (optional: Claude billed to it), `OPENAI_API_KEY` (optional, E16: the owner's OpenAI). E16: `"llm": { "provider": "claude" | "openai", "openaiModel": "gpt-5.4-mini" }` (per user, picked in Profile → Connections; the Claude model is `models.text`). With login on, every user's own keys (`YT_*`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, Telegram), the owner's too, are saved encrypted in MongoDB with `SECRETS_KEY` (the owner's `.env` values are copied in once at start-up); jobs get `SHORTS_OWN_KEYS=1` and only their user's saved keys. With login off, `.env` is used. E19 (`backend/.env`, server settings, never a user's key): `SHARED_YT_CLIENT_ID` + `SHARED_YT_CLIENT_SECRET` (the site's Web application OAuth client) and `SHARED_YT_API_KEY`: a user with no YouTube app of their own gets them as `YT_*` (`SHORTS_YT_APP` / `SHORTS_YT_KEY=shared`); `YT_SHARED_UNITS_PER_USER` (default 3000) is each such user's daily share of the project's 10,000 YouTube units (the owner has none); `deploy/GOOGLE-APP.md`. Login (E13, `backend/.env`): `SMTP_USER` + `SMTP_PASS` (Gmail address + app password) turn it on together with `MONGODB_URI`; optional `SMTP_FROM`, `SMTP_HOST`, `SMTP_PORT` (default `smtp.gmail.com:465`) and `AUTH_ALLOWED_EMAILS` (comma-separated; empty = anyone can sign up).
