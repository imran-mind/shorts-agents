# Architecture

How Shorts Agent is put together: two packages (`backend/`, `frontend/`) in one repository, talking over a small JSON API.
Product context: `prod-vision.md`. Tools: `tech-stack.md`. Build order: `backlog.md` (this split is epic E11).

## The picture

```
                    ┌──────────────────────── your computer ────────────────────────┐
  phone (Telegram)  │                                                               │
  ◄──── approve ────┤  backend/  (Node 22 + TypeScript, no framework)               │
                    │  ├─ CLI           npx tsx src/cli.ts <cmd>   (plan, run, tick…) │
  YouTube APIs ◄────┤  ├─ pipeline      research → … → publish  (one run file/run) │
  Claude (claude -p)│  ├─ agents/       one file per step, lib/llm.ts for Claude    │
                    │  ├─ API server    127.0.0.1:4788  /api/*  /media  (JSON only) │
                    │  ├─ video/        Remotion + Kokoro (own package, Python venv)│
                    │  └─ data/         run files, collections, logs (git-ignored)  │
                    │     (MongoDB, optional: users, profiles + settings, videos)   │
                    │        ▲                                                      │
                    │        │ fetch /api/* (Vite proxy in dev and preview)         │
                    │  frontend/  (React 19 + Vite + TypeScript)                    │
                    │  └─ dashboard     127.0.0.1:4789  pages, polling, no secrets  │
                    └───────────────────────────────────────────────────────────────┘
                                ▲ optional tunnel (owner's job) to 4789 only
```

- **Backend** owns everything that does work or holds data: the pipeline, agents, Claude calls, YouTube, Telegram,
  the video engine, the scheduler (`tick`, `autorun`), config and secrets, and the HTTP API.
- **Frontend** is the dashboard UI only. It holds no secrets, reads nothing from disk, and never calls YouTube,
  Telegram or Claude. Everything it shows comes from the API; everything it changes goes through the API.
- They share one thing: the **API contract** (`backend/src/api/types.ts`), imported by the frontend as types only.
- **Site routes (E20)**, one single-page app with real paths (Caddy and `vite preview` fall back to `index.html`):
  `/` the public landing page (`pages/landing/`, with the entry chunk) · `/login` and `/signup` the email-code sign-in
  (a signed-in visitor, or login off, goes on to the dashboard) · `/dashboard/<page>` the app, behind `AuthGate`
  (signed out → `/login?next=<path>`, then back) · `/privacy`, `/terms` public · old `/#/<page>` links are moved to
  their paths on load · anything else → `/`. The YouTube callback returns to `/dashboard/profile?youtube=…`.

## Folders

```
/                       CLAUDE.md (map + shared rules), architecture.md, prod-vision.md, tech-stack.md,
                        backlog.md + backlog/, README.md, package.json (npm workspaces), .claude/skills/
  archive/              masters per episode (Google Drive synced; MP4/JPG git-ignored) — stays at the root
backend/                CLAUDE.md, package.json
  src/cli.ts            command router; owns the pipeline order
  src/pipeline.ts       steps in order, resume, timing, failure handling
  src/agents/           one file per agent: run(state)
  src/lib/              llm, store, prompts, youtube, telegram, schemas, settings …
  src/api/              the HTTP API: server.ts (routes), state.ts, drafts.ts, types.ts (the contract)
  prompts/              one .md per agent
  test/                 node:test unit + API tests
  video/                Remotion project (own package.json, Python venv in tts/.venv)
  config.json, .env     settings (committed) and secrets (never committed)
  data/                 runtime state (git-ignored)
frontend/               CLAUDE.md, package.json, vite.config.ts, index.html
  src/main.tsx          entry
  src/app/              shell: sidebar, breadcrumb, router, first-visit setup
  src/api/              client (fetch, loaders, polling), hooks (useAppState, useDrafts …)
  src/pages/            one folder per page: profile, setup, create, runs, drafts, analytics, comments
  src/ui/               shared components (Button with loader, Panel, Badge …) and styles
  src/lib/              pure helpers (formatting, calendar math): unit-tested with node:test
  e2e/                  Playwright tests against a fixture backend + the frontend
```

## Runtime: processes and ports

| Process | Started by | Port | What it does |
|---|---|---|---|
| Backend API | `npm run dashboard` (or `npm run api -w backend`) | 127.0.0.1:4788 | JSON API, media files, starts CLI jobs |
| Frontend | `npm run dashboard` (`vite preview` of the build) / `npm run dev -w frontend` | 127.0.0.1:4789 | serves the UI; proxies `/api` and `/media` to 4788 |
| CLI jobs | the API (`/api/cmd`, `/api/generate`), the owner, the OS scheduler | — | `plan`, `run`, `tick`, `login` … one at a time, log in `backend/data/logs/` |
| Tick | OS scheduler every `ops.tickMinutes` | — | publish approved videos, Telegram replies, analytics, starts `autorun` on scheduled days |

`npm run dashboard` at the root starts both servers and stops both together. Each also runs alone.

**Why a proxy, not cross-origin calls by default.** The browser sees one origin (4789), so a tunnel exposes one port,
cookies/CSP stay simple, and the backend's "this computer only" checks still see the real client (the proxy adds no
forwarding headers; the tunnel's `cf-connecting-ip` passes through). For a frontend hosted elsewhere, the backend
also accepts **CORS** from origins listed in `DASHBOARD_ORIGINS` (default: the local frontend origins).

## The API contract

All JSON. Writes are `POST` and need the header `x-shorts-dashboard: 1` (a browser can't send it cross-site
without CORS approval). Errors are `{ "error": "<what to do>" }` with a 4xx status.

| Route | Method | Purpose |
|---|---|---|
| `/api/state` | GET | everything the pages show: profile, settings, runs, approval, KPIs, replies, ideas, connections, masked keys, job |
| `/api/log?from=` | GET | the live terminal: the running job's log from a byte offset |
| `/api/drafts?month=` | GET | Video drafts: one month of finished videos, counts per day |
| `/media?p=` | GET | an MP4/JPG/TXT inside the video output, archive or data folders (range requests) |
| `/api/cmd?c=` | POST | start `plan`, `run`, `tick`, `login`, `telegram-id` (409 while another job runs) |
| `/api/generate` | POST | make a video now from a prompt (or the AI's pick) |
| `/api/approve?ep=` · `/api/reject?ep=` | POST | decide on a waiting video |
| `/api/ideas` | POST | add, edit, delete, reorder ideas by date |
| `/api/schedule` · `/api/settings` · `/api/profile` | POST | run mode, video settings, channel profile sections |
| `/api/reply?id=&action=` | POST | post, skip or rewrite a reply draft |
| `/api/secret?name=` | POST | one key in full: only for a browser on this computer, never through a tunnel |
| `/api/auth/me` | GET | login on? the signed-in email, user id and whether they own the dashboard (open without a session) |
| `/api/youtube/connect` · `/api/youtube/callback` | GET | Connect YouTube: off to Google, and back (the callback is checked by its one-time `state`, not the cookie) |
| `/api/youtube/disconnect` · `/api/connections/telegram` | POST | disconnect YouTube · save or remove the user's own Telegram bot (encrypted) |
| `/api/auth/request` · `/api/auth/verify` · `/api/auth/logout` | POST | email a 6-digit code · check it and set the session cookie · end the session (open without a session) |

Types for every request and response live in `backend/src/api/types.ts`. Changing a route means changing that file,
the server, the frontend client and the API tests together.

## Feature config (E21)

- **`backend/config/features.yml`** (committed, no secret values) decides the voice providers, AI writers (Claude,
  OpenAI, Gemini) and video models offered, with prices and one default each, whose keys pay (`keys.mode`) and which
  settings sections show. `features.<FEATURES_ENV>.yml` is merged over it. `lib/features.ts` is the only reader: it
  validates the file at start-up (a bad file stops the server and every job) and answers `pick()` / `resolve()`, so
  `ask()`, `work()`, `voiceArgs`, samples and cloning never use a turned-off provider or model.
- Saved choices that were turned off move to the default (`syncSaved`: first `/api/state` per user, every job).
  `/api/settings` refuses turned-off choices (400); a hidden section's routes answer 404 (`routeSection`).
- `GET /api/config/public` gives the frontend the shown sections and the enabled options, built field by field
  (never key names, prices or the keys mode); `FeaturesProvider` loads it before any page renders.
- `keys.mode: platform`: `envFor` gives every job the site's provider keys from `.env`; users save no keys.
- `/api/state.youtube.status` (connected / reconnect / none) comes from one OAuth token refresh per user, at most
  every 15 minutes: an OAuth call, not a YouTube API call (rule 9 still holds for the YouTube API). The refresh
  token is sealed at rest with `SECRETS_KEY`. Details: `docs/config/README.md`.

## Data

- **One run file per run**: `backend/data/runs/<YYYY-MM-DD>[-n].json` (steps done, outputs, log, cost, step timing).
- **Collections** in `backend/data/`: hook bank, content map, lessons, posted, stats, ideas, reply drafts, Telegram offset.
- Only `backend/src/lib/store.ts` reads or writes them (atomic writes). The API reads through the store too.
- `config.json` is the owner's settings; the dashboard edits it only through validated API routes.
- **MongoDB (optional, E12).** With `MONGODB_URI` in `backend/.env`, the user's profile + settings and an index of
  their videos live in MongoDB (database `MONGODB_DB`, default `shorts_agent`), one user per machine for now
  (`SHORTS_USER_ID`, default `owner`). Collections: `users`, `profiles` (one per user: `profile` = channel, handle,
  niche, description, audience; `settings` = the rest of the config) and `videos` (one per user and episode: title,
  status, version, length, cost, time to make, YouTube id, and the paths of the MP4, cover, contact sheet, archive
  folder and upload pack). `lib/db.ts` is the only module that imports the driver; `lib/persist.ts` attaches it to
  the store at start-up (seeding the profile from `config.json` the first time), and every run save upserts the
  video document in the background (a failed write is logged, never fails the run). `cli db sync` backfills;
  `cli db export` writes the profile back to `config.json`. Without `MONGODB_URI` nothing of this runs.

## LinkedIn workspace (E35, E36)

- **Workspaces.** `/dashboard/home` is the platform picker; `/dashboard/<page>` pages belong to the Shorts studio,
  `/dashboard/li-<page>` to LinkedIn (calendar, drafts, profile, rhythm, setup, review, handoff). The shell shows the
  menu of the current workspace; `settings.workspace` remembers the last one. `sections.linkedin` in features.yml turns
  the workspace off (its routes 404).
- **Data (MongoDB only).** `linkedin_profiles` (one per user: source pdf/linkedin/typed, captured profile, expertise,
  pillars, voice, post types, rhythm, notifications, setup step) and `linkedin_posts` (one per post: user, day, type,
  idea and thoughts, status idea → review → approved → posted, versions with who made each, approval time, post link,
  email sent). Every query is filtered by the signed-in user's id. Without MongoDB the workspace is hidden.
- **API.** `/api/linkedin/*` in `api/linkedin.ts`: profile (GET, save, PDF upload), settings, posts (list, add idea,
  edit, move, delete), draft now, refine, restore a version, approve, mark posted. Contract types in `api/types.ts`.
- **AI.** `lib/linkedin.ts` builds the prompts (`prompts/linkedin-profile.md`, `linkedin-post.md`,
  `linkedin-refine.md`) and schemas; every call goes through `ask()` on the user's writer, cost on the user's spend.
  The profile PDF is read by Claude with a Read tool scoped to that one file, then deleted.
- **Schedule.** The 30-minute tick drafts each user's next posting day by its "draft ready by" time the day before,
  then emails the approval request (`lib/mail.ts`) and the reminder. The email's links open
  `/dashboard/li-review?post=<id>`; the login page returns there after sign-in.
- **Hand-off, no posting.** The API never calls LinkedIn's Posts API in this phase; approved posts are copied and
  opened in the LinkedIn composer by the user. Connect with LinkedIn (OpenID Connect) is only for name, photo, email.

## Security

- Both servers bind to **127.0.0.1**. Remote access is the owner's tunnel, pointed at the frontend port.
- The API refuses requests whose `Host` isn't the local API/proxy host, whose `Origin` isn't allowed, and writes without
  the dashboard header. Keys are shown masked in `/api/state`; `/api/secret` answers only a loopback client with no
  proxy/tunnel headers and a local Origin.
- The frontend sends a strict CSP (`script-src 'self'`), renders text through React (no `dangerouslySetInnerHTML`),
  and builds links only from `https:` URLs.
- **Login with an email code (E13).** On when MongoDB and SMTP (`SMTP_USER`, `SMTP_PASS`: Gmail + app password) are
  set; off otherwise (the dashboard prints why). When on, every route except `/api/auth/*` answers 401 without a session
  (the session check sits right after the Host/Origin/header checks in `server.ts`); the frontend shows its login page
  until `/api/auth/me` has an email, and goes back to it on any 401. Rules (`backend/src/lib/auth.ts`): 6-digit codes
  from `crypto.randomInt`, valid 10 minutes, salted SHA-256 stored only, 5 wrong tries burn a code, resend after 60 s,
  5 codes per email per hour, 10 requests per IP per 10 minutes; sessions are 32 random bytes in an `HttpOnly;
  SameSite=Strict` cookie (`Secure` over https) for 30 days, SHA-256 stored only; TTL indexes clean up. Anyone can
  sign up unless `AUTH_ALLOWED_EMAILS` lists who may. The cookie works because the browser reaches the API through the
  frontend's proxy (one origin); a frontend on another origin would need CORS credentials (not built).
- **Several users (E14).** With login on, each email is a user: `OWNER_EMAIL` is the existing user (`SHORTS_USER_ID`,
  `backend/data/`); any other email gets `u-<8 chars>` and `backend/data/users/<id>/` (runs, collections, YouTube
  token, logs, locks) plus its own MongoDB profile, which starts empty with the app's settings. `lib/users.ts` keeps one
  store per user; every route runs on the request's user (`Ctx`), and `/media` serves only the user's own folder,
  archive (`archive/users/<id>`) and episodes in the shared `video/out` (episode ids are unique across users through
  the shared `video/src/scripts.json`). Jobs run with `SHORTS_USER_ID`, `SHORTS_DATA_DIR` and the user's own keys:
  app keys from `.env` (YouTube API key, OAuth client, Google TTS, `ANTHROPIC_API_KEY`), and the user's Telegram bot
  from `user_secrets` (AES-256-GCM with `SECRETS_KEY`), never the owner's. Only one video job runs at a time across
  users (`JOBS_PARALLEL`). Users connect YouTube in the browser (web OAuth, PKCE, one-time `state`), which fills their
  profile from `channels.list?mine=true`. A user may save their own Google app (`YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_API_KEY`,
  S14.9): these replace the shared keys in that user's env only, and changing their client drops their YouTube token.
  Only the owner sees app keys and runs the CLI's `login`; a user sees only the keys they saved. With MongoDB,
  `cli tick` runs one child tick per user (`SHORTS_TICK_ONE=1`).
- **The site's YouTube app (E19).** `SHARED_YT_CLIENT_ID`/`SECRET` and `SHARED_YT_API_KEY` in `.env` are the site's own
  Google app: a user who saved no YouTube app of their own gets them as `YT_*` in their job env, so Connect YouTube is
  the only step. Their own app (Profile → Connections → YouTube → Advanced) always wins. The token file records the
  client that made it; a different client asks to connect again. One Google project has one daily quota, so each
  non-owner on the shared app gets `YT_SHARED_UNITS_PER_USER` units a day, counted in their own day file (reads,
  uploads, thumbnails). Owner steps for verification and quota: `deploy/GOOGLE-APP.md`.
- **Own keys and AI per user (E16).** With login on, every user, the owner included, runs only on keys they saved in
  Profile → Connections (`POST /api/connections/keys`; `user_secrets` holds one document per user, `{ userId, keys: { NAME: sealed }, importedFromEnv?, updatedAt }`, each key changed with its own `$set`/`$unset`): their YouTube app (`YT_*`), their
  `ANTHROPIC_API_KEY` and/or `OPENAI_API_KEY`, their Telegram bot. The owner's `.env` values are copied in once at
  start-up (`importOwnerKeys`, recorded as `importedFromEnv`; never from a job). `envFor` removes the `.env` values of these (and Claude's
  login tokens) and sets `SHORTS_OWN_KEYS=1`, so `lib/llm.ts` never falls back to the machine's Claude login; a job
  with `SHORTS_OWN_KEYS=1` drops what `process.loadEnvFile` would fill in. Login off: `.env` as before.
  Run locally (`npm run dashboard` sets `SHORTS_LOCAL=1`), Claude uses the computer's own Claude login, never a key;
  the deployed image (`NODE_ENV=production`) ignores `SHORTS_LOCAL`, so the hosted site always bills each user's key.
  Each profile has `llm.provider` (`claude` | `openai`) and a model: `ask()` (the text steps) goes to Claude Code or
  to the OpenAI Responses API (`lib/openai.ts`, `fetch`, JSON schema plus `web_search`); `work()` (video edits, frame
  check) is always Claude. Run cost entries carry `provider`; `/api/state.ai` shows this month's spend by AI and which
  key is missing, and Generate/plan/run answer 400 naming it.
- **Your own voice (E18).** Profile → Audio settings picks the voice engine: Kokoro (free, local), Google Chirp,
  or the user's own cloned voice at **Fish Audio** (model `video.fishModel`, `s3-pro-free` by default) or **Sarvam**
  (Indian languages), each on the user's own key (`FISH_AUDIO_API_KEY`, `SARVAM_API_KEY`). The browser records a set
  paragraph (20–120 s, a 16-bit 24 kHz mono WAV made in JS) and sends it once to `POST /api/voice/clone` with the
  user's consent; `lib/voiceclone.ts` clones it at the provider and only the voice id, the dates and the language read in (S18.7: English, or Hindi in Devanagari; `lib/clonescripts.ts`) are kept
  (`video.clones.<provider>`); the recording is never written to disk. `POST /api/voice/remove` deletes it at the
  provider. `voice.py --engine fish|sarvam` voices the episode with the clone (word timing from pauses, as for
  Google); without the key or a clone the episode falls back to Kokoro and the run log says why. Sarvam also offers
  its own voices (S18.6, `bulbul:v4-flash`, chosen per video language, no clone needed), and every voice can be heard
  first: `POST /api/voice/preview` returns one sentence as `audio/wav` on the user's key (kept in memory for an hour).
- Secrets live only in `backend/.env`. Never commit `.env`, `data/`, tokens, MP4 or JPG files.

## Deployment (E15)

```
GitHub (push) ── CI: typecheck · unit + MongoDB · Playwright · image build
      │ main, CI green
      ▼
Cloud Build trigger deploy-main (cloudbuild.yaml; was the Actions Deploy workflow) ──► Artifact Registry (app + web images)
      │ gcloud compute ssh --tunnel-through-iap → /opt/shorts/vm-deploy.sh <sha>
      ▼
Compute Engine VM (Docker, host network)
  web  : Caddy :443  https://lets-gosocial.com (SITE) → /srv (dashboard) · /api, /media → 127.0.0.1:4788 (Host rewritten);
         www + the old <ip>.sslip.io (SITE_ALIASES) redirect to it
  api  : cli dashboard (127.0.0.1:4788)              ─┐  .env from Secret Manager (shorts-env)
  tick : cli tick every 30 min, every user            ─┤  state on the VM disk: /opt/shorts/state
                                                        └► Cloud Storage gs://shorts-videos-<project>/users/<id>/<ep>/…
                                                        └► MongoDB (the owner's cluster): profiles, users, sessions, videos (URLs only)
```

- **Videos in Cloud Storage.** When a video is ready (approval asks), `saveToBlob` uploads the MP4, cover and contact
  sheet to `users/<userId>/<episode>/v<n>-<file>`; `run.blob` keeps the URLs and the MongoDB video entry keeps only
  them. The dashboard plays them through `/media?p=gs://…` (streamed with Range, only the user's own prefix). Steps that
  need the file (`publish`, `draft`, the thumbnail) use the working copy or download it back (`mp4Of`).
- **Deleted one day after done** (`lib/videofiles.ts`): rejected → one day after the decision; approved → one day
  after it reached YouTube (the scheduled upload or the private draft). The tick deletes the objects and local files and
  marks `run.expired`; that save deletes the MongoDB entry (`syncVideo`), and Video drafts shows "Video deleted".
  An approved video still waiting for its slot is never deleted.
- **Security.** The API still binds to 127.0.0.1; only Caddy listens publicly. SSH only through IAP. The VM's service
  account may touch only its bucket, pull images and read its secret.

## Scaling path

The split is built so each side can grow without the other:

1. **Frontend anywhere.** It's a static build; host it on any static host and set `VITE_API_URL` + `DASHBOARD_ORIGINS`.
2. **API behind a real gateway.** The API is plain request/response over the store; adding auth (session or token)
   is one middleware in `src/api/server.ts`.
3. **Storage.** `store.ts` is the only data access layer; MongoDB attaches behind it (E12) for profile, settings
   and videos, keyed by user. Run files and the other collections can move the same way, one story each; several
   users then need only a login in front of the API that picks `SHORTS_USER_ID` per request.
4. **Jobs.** CLI jobs start one at a time through `start()`; a queue (one worker per machine, or a render box for
   `video/`) replaces it behind the same `/api/cmd` route.
5. **Video engine.** `backend/video` is its own package; it can move to its own machine and be called by the
   `video` agent over a job queue.

## Testing

| Layer | Tool | Where |
|---|---|---|
| Backend logic, agents (LLM mocked), API routes | `node:test` | `backend/test/` |
| Frontend pure helpers | `node:test` | `frontend/src/**/*.test.ts` |
| Whole dashboard in a browser | Playwright (installed Chrome) | `frontend/e2e/`: fixture backend + frontend |
| Types | `tsc --noEmit` in each package | `npm run typecheck` at the root runs both |

`npm test`, `npm run typecheck` and `npm run e2e` at the root run everything.
