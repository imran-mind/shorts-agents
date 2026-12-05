# E14 · Every signed-in user has their own channel

[← Backlog](../backlog.md)

**Phase:** 11 · **Goal:** each login email is its own user: their own YouTube channel, profile, settings, runs, videos, ideas, comments and keys · **Milestone:** Two people sign in: each sees only their own channel and videos; a new user connects YouTube from the browser and makes videos for their channel

Owner decisions (2026-12-05):
- **App keys are shared; YouTube is each user's own.** The owner's YouTube API key and OAuth client (`.env`) serve everyone. Each user presses **Connect YouTube** and signs in to their own Google account. Each user can save their own Telegram bot, encrypted in MongoDB with `SECRETS_KEY`. The Google TTS key stays an app key.
- **The owner's existing data belongs to `OWNER_EMAIL`** (the owner's login: shaikhimrandev@gmail.com), which maps to the existing user `SHORTS_USER_ID` (default `owner`) and `backend/data/`.
- **Claude is paid with the owner's `ANTHROPIC_API_KEY`** in `.env`, so a deployed app uses the owner's key rather than a Claude login. `claude -p` reads it from its environment, so there is no SDK.
- **Schedules, approvals, publishing, analytics and replies are per user**, through the 30-minute tick.
- **One video at a time across all users** (`JOBS_PARALLEL` raises it).

Rules every later change must keep:
- Every route works on the request's user (`Ctx` in `server.ts`); never `deps.store` inside `routes()`.
- `/media` serves only the user's own files.
- A user's job gets that user's `SHORTS_USER_ID`, `SHORTS_DATA_DIR` and keys, and never the owner's Telegram.
- Only the owner sees app keys and uses the CLI's YouTube login.

### S14.1 Users linked to logins
Status: done (2026-12-05) · Depends on: S13.6
- [x] The `users` collection gets `email` (unique). `OWNER_EMAIL` maps to the owner's existing user id; any other email gets `u-<8 chars>` the first time it signs in.
- [x] The session resolves to the user. `/api/auth/me` returns `userId` and `owner`.

### S14.2 A data folder and store per user
Status: done (2026-12-05) · Depends on: S14.1
- [x] `createStore(root, now, dataDir)`. The owner keeps `data/`; everyone else gets `data/users/<userId>/`. The CLI reads `SHORTS_DATA_DIR`, which may only point at `data/` or one folder directly under `data/users/`.
- [x] A new user's first config is the app's settings with an empty profile, none of the owner's lists (searches, channels, guide link), and their own archive folder (`archive/users/<id>`).
- [x] Every API route works on the request's user.
- [x] `/media` serves only the user's own data folder, their own archive, and the files of their own episodes in the shared `video/out`.
- [x] Episode ids stay unique across users, because every episode is registered in the shared `video/src/scripts.json`.

### S14.3 Jobs per user
Status: done (2026-12-05) · Depends on: S14.2
- [x] Each job runs with the user's folder and keys. Each user has their own job and last job, and the live log shows only your own.
- [x] Only one video job (plan or run) at a time across all users, counting live run and autorun locks in every user's folder; others get "Another video is being made right now". `JOBS_PARALLEL` raises the limit.
- [x] Making a video needs a channel: without one, "Connect YouTube first".

### S14.4 Connect YouTube from the browser
Status: done (2026-12-05) · Depends on: S14.2
- [x] `GET /api/youtube/connect` sends the user to Google, with PKCE and a one-time `state` that lasts 10 minutes.
- [x] `GET /api/youtube/callback` (`YT_REDIRECT_URL`, default `http://127.0.0.1:4789/api/youtube/callback`) saves the refresh token in the user's folder.
  - The user's channel (`channels.list?mine=true`) fills in the name, handle, picture and id.
  - Measuring their Shorts (`seed`) starts in the background.
  - It returns to `#/profile?youtube=connected`, or to an error to show.
- [x] `POST /api/youtube/disconnect` revokes the token and deletes it.
- [x] The profile page shows **Connect YouTube** (or Connected · Disconnect), and the channel picture. The CSP allows `yt3.ggpht.com` and `yt3.googleusercontent.com`.

### S14.5 Connections per user
Status: done (2026-12-05) · Depends on: S14.1
- [x] `POST /api/connections/telegram {token?, chatId?, remove?}` checks the format and saves the values encrypted (AES-256-GCM, `SECRETS_KEY`). They're never shown again.
- [x] The Setup page for a user who isn't the owner has two steps:
  - Connect YouTube.
  - Telegram: paste the token, **Find my chat ID** (runs with the user's token), Save, Remove.
- [x] The owner keeps the current Setup page and the app keys. Other users never see app keys (`/api/state` and `/api/secret`), and only the owner can use the CLI's `login`.

### S14.6 Claude paid with the owner's API key
Status: done (2026-12-05) · Depends on: none
- [x] `ANTHROPIC_API_KEY` in `.env` reaches every `claude -p` call through the job environment. The dashboard prints whether Claude bills that key or this computer's login. `tech-stack.md` records the change.

### S14.7 The tick for every user
Status: done (2026-12-05) · Depends on: S14.3
- [x] With MongoDB, `cli tick` runs one tick per user, one after another. Each runs as a child with that user's folder and keys (`SHORTS_TICK_ONE=1`).
  - A user without a channel is skipped.
  - One failing user never stops the others.
- [x] A user's scheduled day waits while another video is being made. Cleaning up the shared video folder is left to the owner's tick.

### S14.8 Tests and docs
Status: review (built 2026-12-05; owner check below) · Depends on: S14.7
- [x] Unit tests:
  - data folders, new-user config, secrets, the user directory, the job limit
  - `applyChannel`, Connect YouTube (fake Google)
  - two users through the API: profile, ideas, media, keys, jobs, Telegram, connect and disconnect
- [x] E2E: a second user signs in and sees an empty profile with Connect YouTube, only their own connections, none of the owner's videos, saves their Telegram bot, and can't make a video before connecting.
- [x] Docs: `architecture.md`, `tech-stack.md`, README, the CLAUDE.md files and `.env.example`.
- [ ] **Owner check:**
  - Sign in as `OWNER_EMAIL` and see your channel.
  - Sign in as another email and see an empty profile.
  - Connect YouTube with a second channel and see its info.

### S14.9 Users can bring their own Google app
Status: done (2026-12-05) · Depends on: S14.5

Owner request (2026-12-05): for a public rollout, each user can enter their own Google Cloud keys from the dashboard.
- [x] On the Connect page, a user who isn't the owner can save their own `YT_CLIENT_ID` + `YT_CLIENT_SECRET` (together) and `YT_API_KEY`:
  - `POST /api/connections/google {clientId?, clientSecret?, apiKey?, remove?}` checks the formats and saves them encrypted.
  - They replace the app's shared keys for that user only, in Connect YouTube, uploads, analytics and research quota. Without them, the shared keys are used.
- [x] Connect YouTube starts with, and exchanges the code with, the user's own client. Changing or removing the client deletes the user's YouTube token (it only refreshes with the client that issued it), and the user connects again.
- [x] The page shows the redirect URI to add to their OAuth client (with Copy), and whether the user is on their own keys or the shared ones. Profile → Connections has a "Google app: Your own / Shared" row.
- [x] A user sees only the keys they saved (masked), never the app's shared keys, not even masked. Removing the Google keys keeps their Telegram, and the reverse.
- [x] Tests:
  - unit: formats, the env per user, Connect with the user's own client
  - API: save, pair rule, token dropped, remove
  - MongoDB: saved keys come back after a restart
  - Playwright: save, errors, "Using your own keys", remove
