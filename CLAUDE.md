# CLAUDE.md

Guidance for Claude Code in this repository. This file is the map and the rules every part shares.
Each package has its own CLAUDE.md with its commands, layout and rules: **read the one for the folder you work in.**

## What this project is

**Shorts Agent**: a local pipeline that researches, writes, fact-checks, renders and schedules one YouTube Short per run, asks the owner to approve it (Telegram or the dashboard), and learns from each video's day-3 results. Each "agent" is a step that calls Claude Code in headless mode (`claude -p`) and writes its result to a JSON run file. A React dashboard shows and drives all of it.

| Read | For |
|---|---|
| `prod-vision.md` | why, user journey, metrics, risks, phases |
| `architecture.md` | how it fits together: backend, frontend, API contract, data, security, scaling path |
| `tech-stack.md` | which tool for what, what not to use, the `config.json` shape |
| `backlog.md` + `backlog/E<nn>-*.md` | epics → stories with acceptance criteria; the build order |
| `backend/CLAUDE.md` | pipeline, agents, API, video engine: commands, layout, rules, agent contract, domain rules |
| `frontend/CLAUDE.md` | the React dashboard: commands, layout, rules |

- Mockups (8 screens): https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1
- Dashboard prototype: https://claude.ai/artifact/J7TTGgdkMxHC9UCjXg8MZL
- Build plan: https://claude.ai/artifact/5JiurSyMGqHj4FCsbG7896
- Reference implementation (read for ideas, don't copy blindly): https://github.com/Amanshakya-code/BitsLogicReelAutomation

## Repository map

```
backend/        pipeline + agents + JSON API + video engine (Node 22, TypeScript, node:http; optional MongoDB) → backend/CLAUDE.md
frontend/       the dashboard (React + Vite + TypeScript), talks to the backend only via the API → frontend/CLAUDE.md
archive/        masters per episode (Google Drive synced; MP4/JPG git-ignored)
backlog/        one file per epic; backlog.md is the index
.claude/skills/ project skills for the jobs done here again and again (see below)
package.json    npm workspaces: root scripts run both packages
scripts/        dashboard.mjs: builds the frontend and runs both servers together
deploy/         Google Cloud (E15): setup-gcp.sh (one time), compose.yml + Caddyfile + vm-deploy.sh (the VM); Dockerfile at the root
.github/        CI (every push) and Deploy (main, after CI) workflows
```

## Current phase

**E31 · Pro-editor motion quality** built 2026-12-10 (issue #15; 5/10: transitions, sound design, color, endings, automated QA, 60 fps and silence trimming are todo): `backend/src/lib/editing.ts` holds the editing styles (Classic = off, Clean (default), Energetic, Cinematic, Storytelling) and caption styles as data; `video/src/pacing.ts` makes the edit decisions (a cut at each line, punch-ins and punch-outs on word starts every 2–4 s in a varied rhythm, the hook's opening punch, Ken Burns) and `Camera.tsx` applies them to the art; kinetic captions (the word pops, key words emphasized, Devanagari font); Video settings → Editing style + Captions; each video pins its style (`run.editing`, `editing` in its script file; none = classic); `sections.editingStyle` in features.yml turns the engine off. **E30 · Observability with New Relic** built 2026-12-10 (issue #22; 4/9: the APM and Browser agents wait for the owner's approval of new tools, infrastructure, logs and deploy markers for the account): `lib/events.ts` `trackEvent()` with a typed catalog (`docs/observability/events.md`) posts to New Relic's Event API with `fetch`, off until `NEW_RELIC_ACCOUNT_ID` + `NEW_RELIC_LICENSE_KEY`; the pipeline sends each stage, the outcome and the cost breakdown (`lib/pipelineEvents.ts`), `ask()`/`work()` every AI call (metadata only), the API sign-ups, sign-ins, reviews, approvals, clones and quota hits; `deploy/newrelic/dashboard.json` and `docs/observability/alerts.md`. **E29 · Security hardening** built 2026-12-10 (issue #24; 5/8: delete my account, a site-wide spend breaker and the owner's manual actions are todo): `docs/security/audit-report.md` (findings SEC-01…14, none Critical/High open); per-visitor limits from the proxy's X-Forwarded-For (`clientIp`; `TRUST_CF_CONNECTING_IP` only for a Cloudflare tunnel), `lib/ratelimit.ts` (all, writes, sign-in), security headers on every API answer and in Caddy, production 500s without paths, `lib/seclog.ts` security events, CI `security` job (`scripts/secret-scan.mjs`, `npm audit`), `SECURITY.md`. **E28 · Monetization-safe, original content** built 2026-12-10 (issue #26; 7/9: regenerate-with-angle and the owner's check of the guide are todo): a `safety` step after the fact check (`lib/safety.ts`, `agents/safety.ts`, `prompts/safety.md`) scores similarity to the creator's last 20 videos (the script step rewrites once at ≥ 60), classifies sensitive advice, distressing content and clickbait, decides disclosure per video, and saves a Safe / Review / High risk verdict with fixes (`run.safety`; guidance only, never blocking); Create → "Your angle" (`run --angle`); a `review` step makes Create/CLI videos wait for the creator to edit and approve the script (`review.script`, `POST /api/review`; scheduled videos go on); draft cards show the checklist, Analytics → Channel health (`GET /api/health`), `/dashboard/guide` (English + Hindi). **E27 · Professional on every phone and tablet** built 2026-12-10 (issue #17; 5/6: real-device and Lighthouse checks are todo): phones (< 768 px) get a sticky top app bar and a bottom tab bar (Create, Generation, Drafts, Profile, More → a bottom sheet with the rest and Log out), tablets (768–1023 px) an icon rail, desktops the sidebar as before; Video generation lists the steps instead of the graph on phones; every control is ≥ 44 px and inputs 16 px on phones; a web app manifest; `frontend/e2e/mobile.spec.ts` checks no sideways scroll at 360–1280 px and saves screenshots. **E26 · Video templates by channel category** built 2026-12-10 (issue #23; 6/8: admin screen, rendered previews, onboarding and New Relic events are todo): `backend/config/templates.yml` (25 categories, versioned templates; checked by `lib/templates.ts` at start-up) is the data; Profile → Video templates (`#vtpl`) picks the category and the default template (`template` in the settings), Create → Template → Change picks one for a video (`run --template <id>`); each new run keeps a snapshot (`run.template`) that the script prompt (`{{template_rules}}`), the style step and the music mood read; precedence: the video's choice > the user's settings > the template > Classic Explainer. **E25 · One workflow per video** built 2026-12-10 (issue #21; 3/4: cancel a running video and in-app notices are todo): Video drafts → "Your videos" (`GET /api/videos`, `api/videos.ts`) lists every video started in 30 days as queued / making (step + %) / completed / failed with tabs and counts; a card opens `/dashboard/runs?run=<id>` (that run's own `/api/state?date=`); Retry runs `run --run <id>` from the failed step. **E24 · Daily video quota** built 2026-12-10 (issue #25; 5/6: New Relic events wait for #22): each user may start `quota.daily` (else the owner's `quota.defaultDaily`, else `USER_DAILY_VIDEOS`, else 1) new videos a day, midnight IST (`lib/quota.ts`, counted from run files: failed-before-video runs are refunded); `/api/generate` answers 429 `DAILY_QUOTA_EXCEEDED` and the job checks again; scheduled ideas past it are `skipped`; a warning banner (English + Hindi) and "N of M videos left today"; the owner's Admin → Users (`/dashboard/admin`, `/api/admin/*`, audited) and `npm run quota`. **E23 · Multi-LLM** built 2026-12-10 (issue #20; 5/8: streaming, compare and the admin usage table are todo): Create → "Write with" picks the AI for one video (`run --writer provider:model`, pinned on the run; `pipeline.ts` `pinWriter` makes every step and edit use it); `ask()` retries a rate limit or outage twice (2 s, 6 s) and then asks `ai.writer.fallback` in `config/features.yml` (skipping keyless or turned-off providers); every run cost records its model and fallback, and each draft card shows "Cost by step". **E22 · Video layout** built 2026-12-10 (issue #19; 7/8: avatar placement waits for #14; S22.8: a 16:9 video is posted as a regular video, never #shorts; S22.7: a waiting draft switches layout with "Make it 16:9/9:16" (`relayout <eNN> <layout>`, `agents/relayout.ts`), re-rendered from the same script, voice and plan and asked again): `backend/src/lib/layouts.ts` is the one config of each layout (Reel 9:16 1080×1920, the default and what every older video is; Desktop 16:9 1920×1080): size, safe areas, caption sizes, art scale, motion. Video settings picks the default (`video.layout`), Create picks it per video (`run --layout`, pinned on the run and the script file), the composition, scenes, captions and contact sheet follow it, and Video drafts shows a 9:16/16:9 badge and plays each in its own frame. **E20 · Let's Go Social landing page** built 2026-12-09 (owner: fill the `TODO(owner)` copy in `frontend/src/pages/landing/content.ts`): `/` is the public landing page (hero storyline animation in SVG + Framer Motion, sections, SEO, `robots.txt`, `sitemap.xml`, share image), `/login` + `/signup` match it, and the dashboard moved to real paths `/dashboard/<page>` behind the login (old `#/` links redirect). Fonts are self-hosted. **E19 · Just connect YouTube** built 2026-12-09 (owner steps pending: `SHARED_YT_*` in `deploy/prod.env`, test users, Google verification and quota, `deploy/GOOGLE-APP.md`): the site's own YouTube app (`SHARED_YT_CLIENT_ID/SECRET`, `SHARED_YT_API_KEY`) is used by every user without their own, so a user only presses Connect YouTube; their own app is under Advanced; each non-owner gets a daily share of the quota (`YT_SHARED_UNITS_PER_USER`, default 3,000). **E21 · Feature flags and settings config** built 2026-12-09 (issue #27; owner: production keys + deploy pending): `backend/config/features.yml` decides the voices, AI writers (Claude, OpenAI, Gemini) and video models offered, their cheapest defaults (Fish S3 Pro free / Kokoro, Haiku, Sonnet), whose keys pay (`keys.mode: platform`: the site's) and which sections show; `docs/config/README.md`. **S15.8 · Our own domain** 2026-12-09: the site is https://lets-gosocial.com (Hostinger DNS `A @` → the VM; `SITE` / `SITE_ALIASES` repository variables, www and the old sslip.io address redirect). **E18 · Your own voice** built 2026-12-09 (owner check with a real Fish Audio / Sarvam key pending): Profile → Audio settings holds the voice engine (Kokoro, Google, Fish Audio, Sarvam), its key, Clone my voice, Sarvam's own voices and a Play sample for every voice (S18.6): the browser records a set paragraph, `POST /api/voice/clone` clones it at the provider with consent, only the voice id is kept (`video.clones`), and `voice.py --engine fish|sarvam` voices videos with it (else Kokoro, with a note). **E17 · Open to anyone** built 2026-12-06 (privacy and terms approved by the owner 2026-12-09): open sign-up with daily caps (`AUTH_NEW_USERS_PER_DAY`, `AUTH_CODES_PER_DAY`), Check my keys (`check-keys`), a line for the shared server (one video at a time, place + Cancel), `USER_DAILY_VIDEOS` per user (the owner has none), jobs locked to their own episode (`jobTools`, `claudeEnv`, one script file per episode), public `#/privacy` and `#/terms`. **E16 · Each user brings their own keys and picks their AI** built 2026-12-06: with login on, every user, the owner too, runs only on their own keys (YouTube app, Claude, OpenAI, Telegram, Google voice), encrypted in MongoDB and edited in Profile → Connections (the owner's .env keys copied in once); Claude or OpenAI (Responses API, `fetch`) for the text steps, with a model per user and spend by AI; video edits and the frame check stay on Claude. **E15 · Deploy to Google Cloud** built 2026-12-05 (first deploy pending, S15.7): one VM with Docker + Caddy (`Dockerfile`, `deploy/`), CI/CD in `.github/workflows/`, videos in Cloud Storage deleted 1 day after done. **E14 · Every user has their own channel** built 2026-12-05 (owner check pending): each login is its own user (data folder, MongoDB profile, Connect YouTube, own Telegram), Claude on `ANTHROPIC_API_KEY`, the tick for every user. **E13 · Login with an email code** done 2026-12-05: Gmail SMTP codes, users and sessions in MongoDB, every API route behind a session when MongoDB + SMTP are set. **E12 · MongoDB persistence** done 2026-12-05: profile, settings and videos in MongoDB when `MONGODB_URI` is set, else `config.json`. E11 (frontend/backend split) done 2026-12-05: `backend/` (API on 4788) + `frontend/` (React on 4789). Phases 1–7 and E10 built 2026-12-03/04; owner checks still pending: M1 (S3.6), M2 (S4.9; music waits for S0.6), M3 (`login` done, uploads wait for the API audit), M4 (a full week with only phone approvals), phase 6 (needs real day-3 results). Update this line when an epic is done. Only build what the current story needs.

## Commands (repository root)

```bash
npm install                          # both packages (npm workspaces)
npm test                             # every package's unit tests
npm run typecheck                    # tsc in every package (+ e2e); must be clean before finishing a task
npm run e2e                          # dashboard end-to-end tests (Playwright, installed Chrome)
npm run dashboard                    # API on 127.0.0.1:4788 + React dashboard on 127.0.0.1:4789 (Ctrl+C stops both)
npm run cli -- <command>             # the backend CLI from the root, e.g. npm run cli -- status
```

Backend and video-engine commands: `backend/CLAUDE.md`. Frontend commands: `frontend/CLAUDE.md`.

## Project skills (`.claude/skills/`)

| Skill | Use it to |
|---|---|
| `build-story` | pick the next story, restate its criteria, build, check, record it done, commit |
| `new-agent` | add a pipeline step: schema → prompt → agent → test → pipeline → dashboard graph |
| `new-api-route` | add or change an API route: contract → server (security checks) → tests → frontend call |
| `new-page` | add a dashboard page: route → sidebar → page → helpers + tests → e2e |
| `checks` | run typecheck, unit and e2e tests, and read their failures |

## Shared rules

- **Stack is decided** in `tech-stack.md`. **Never substitute or add** a tool, framework or library that isn't listed there without asking the owner first. If a listed tool doesn't work, stop and report it; don't switch stacks to work around it.
- **Backend and frontend meet only at the API.** The contract is `backend/src/api/types.ts`; the frontend imports it as types only and never reads `backend/data`, `.env` or config files. A route change updates the contract, the server, the client and the tests together.
- **Secrets only in `backend/.env`.** Never commit `.env`, `backend/data/`, tokens, or MP4/JPG files. `.env.example` is committed with placeholders only.
- **Both servers bind to 127.0.0.1.** Remote access is the owner's job (tunnel + login).
- **Never publish without the owner's approval**, never post comment replies unless allowed (`reply.autoPost` or an approved draft), and accept Telegram updates only from `TELEGRAM_CHAT_ID`. Details: `backend/CLAUDE.md`.
- **Never copy** other creators' scripts, footage, audio or thumbnails. Hooks from outliers are rewritten as generic templates.
- Don't add a dependency without a clear reason; prefer built-ins (`fetch`, `node:http`, `node:test`).

## How to work in this repo

1. Read `prod-vision.md`, `architecture.md`, `tech-stack.md`, this file and the package CLAUDE.md before starting a task.
2. **Work from `backlog.md` (index) and `backlog/E<nn>-*.md` (one file per epic), one story at a time**: the first `todo` story whose dependencies are `done`, unless the owner names one. Restate its acceptance criteria first; mark it `done (date)` when all are met and the owner has seen it, and update the index's Done column (`npm test` checks it). Build only what the story needs; if it needs something from a later story, stub it and say so.
3. New work the owner asks for becomes stories in an epic file first (a new epic gets `backlog/E<nn>-<slug>.md` and a row in `backlog.md`).
4. Before finishing: `npm run typecheck` and `npm test` pass (and `npm run e2e` when the dashboard changed); update `backend/.env.example`, `backend/config.json` defaults and the config shape in `tech-stack.md` if you added settings; update "Current phase" if an epic finished.
5. Keep prompts and schemas in sync, and the API contract and its client in sync: changing one means checking the other.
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
| 7 · Dashboard + schedule | dashboard server + UI (see prototype), launchd/cron install command | A full week runs with only phone approvals |
| 8 · Frontend / backend split (E11) | `backend/` + `frontend/` packages, API contract, React dashboard, project skills | The dashboard runs as two servers and every page works as before |
