# Shorts Agent

A local pipeline that researches, writes, fact-checks, renders and schedules one YouTube Short per run. You approve each video on your phone (Telegram), and it learns from each video's day-3 results. Every step calls Claude Code headless (`claude -p`) and saves its result to a JSON run file in `backend/data/runs/`. Two packages: `backend/` (pipeline, agents, JSON API, video engine) and `frontend/` (the dashboard).

- What and why: `prod-vision.md` · design: `architecture.md` · tools: `tech-stack.md` · how to build: `CLAUDE.md` (+ `backend/CLAUDE.md`, `frontend/CLAUDE.md`) · stories: `backlog.md` (one file per epic in `backlog/`)

`cli` means `npx tsx src/cli.ts`, run in `backend/` (or `npm run cli -- <command>` from the repository root). Other commands run from the root unless they say otherwise.

## 1. Setup from zero

1. **Node 22.** `node -v` must print `v22.x`. With nvm on Windows (admin terminal): `nvm install 22` then `nvm use 22`.
2. **Claude Code.** Install it, run `claude` once and `/login`. Check that `claude --version` works. No Anthropic API key is used.
3. **Packages:** `npm install` at the root (both packages), then `cd backend/video && npm install && cd ../..`.
4. **Voice (Kokoro, Python 3.10–3.12):**
   ```bash
   cd backend/video
   py -3.12 -m venv tts/.venv                     # macOS/Linux: python3 -m venv tts/.venv
   tts/.venv/Scripts/python -m pip install torch --index-url https://download.pytorch.org/whl/cpu
   tts/.venv/Scripts/python -m pip install "kokoro>=0.9.4" soundfile "misaki[en]"
   ```
   macOS: `brew install espeak-ng`. Linux: `apt install espeak-ng`. Windows needs nothing extra.
5. **Keys:** copy `backend/.env.example` to `backend/.env` and fill in what you have. Every key is optional; a missing one skips that part or falls back to a manual path.
   - `YT_API_KEY`: Google Cloud console → APIs & Services → Credentials → API key (enable *YouTube Data API v3*). Used for research.
   - `YT_CLIENT_ID`, `YT_CLIENT_SECRET`: an OAuth client of type *Desktop app* (enable *YouTube Analytics API* too). Then run `cli login` and accept in the browser. This saves `backend/data/youtube-token.json`.
   - `MONGODB_URI` (optional): `mongodb://127.0.0.1:27017` for a local MongoDB, or a remote `mongodb+srv://…` URI. Your profile, settings and a list of every video (with its file paths) are then kept in MongoDB; run `cli db sync` once to copy them in. Without it they stay in `backend/config.json`. `cli db export` writes the MongoDB profile back to `config.json`.
   - `TELEGRAM_BOT_TOKEN`: from @BotFather. Message your bot once, run `cli telegram-id`, and put **your** chat ID (not the bot's) in `TELEGRAM_CHAT_ID`.
6. **Channel profile:** edit `backend/config.json` (or the dashboard's Profile & settings page) (name, handle, niche, audience, description, searches, schedule, `reply.guideLink`). Every writing prompt uses it.
7. **Check:** `cli status` lists what's connected. `npm test` and `npm run typecheck` should pass.
8. **First run:** `cli plan` prints a fact-checked script without making a video. `cli run` makes the full video and asks you on Telegram.
9. **Unattended:** `cli schedule` installs the tick every 30 minutes; it starts the day's videos on the days and time chosen on the dashboard's Create videos page (`config.ops`, this computer's clock). It uses launchd on macOS, Task Scheduler on Windows, and prints crontab lines on Linux. `cli schedule --print` shows them first; `cli unschedule` removes them. The log goes to `backend/data/agent.log`. Moving the project folder means running `cli schedule` again.

## 2. Every command

| Command | What it does |
|---|---|
| `cli status` | Keys and logins, quota used today, collections, last run, Claude cost (today, 7 days, per step) |
| `cli plan [--new]` | Research → hooks → strategy → script → fact check. No video |
| `cli run [--new]` | Full pipeline; resumes after the last finished step. `--new` starts another run today (`-2`, `-3`) |
| `cli step <name>` | Re-runs one step on today's run (e.g. `step script`, `step cover`) |
| `cli tick` | Reads Telegram, resumes approved runs (publish), saves stats snapshots and verdicts, drafts and posts replies, weekly cleanup. Every 30 min |
| `cli approve <eNN>` | Approves without Telegram. The next tick publishes |
| `cli posted <eNN> <link>` | Records a video you uploaded by hand from its upload pack |
| `cli replies` | Drafts replies to new comments; posts approved ones (needs `login`) |
| `cli analytics` | Stats snapshots, day-3 verdicts, remix (hits) and lessons (flops) |
| `cli seed` | Seeds the content map with your past videos |
| `cli login` | YouTube OAuth in the browser; saves the refresh token to `data/` |
| `cli telegram-id` | Prints chat IDs that messaged the bot |
| `npm run dashboard` | (repository root) The dashboard: http://127.0.0.1:4789, with its JSON API on 4788. Ctrl+C stops both. Local only |
| `cli dashboard` | The JSON API alone on http://127.0.0.1:4788 (the dashboard is `frontend/`) |
| `cli schedule [--print]` / `cli unschedule` | Installs or removes the OS jobs |
| `cli cleanup [--dry-run]` | Deletes render temp files, contact sheets > 14 days, screenshots > 30 days, voices of archived episodes. Never `archive/` or `data/*.json` |
| `npm test` · `npm run e2e` | Unit tests · dashboard end-to-end tests (Playwright, installed Chrome, the built frontend on fixture data) |

Settings worth knowing: `publish.requireApproval` (keep `true`), `publish.auditPassed` (`false` = upload packs instead of API uploads), `reply.autoPost` (`false` = you press Post), `limits.dailyUsd` (optional Claude spend cap, checked before the video step), `AGENT_DEBUG=1` in `backend/.env` (prints every Claude call's cost).

## 3. Approving a video

When a video is ready you get it on Telegram with **Approve** and **Edit** buttons.
- **Approve:** the next tick schedules it in the next free slot (`publish.schedule`). Until the YouTube API audit passes, you get an upload pack in `archive/<year>/<eNN-slug>/upload-pack.txt` instead. Upload by hand, then run `cli posted <eNN> <link>`.
- **Edit:** press Edit and type what to change (“make line 3 shorter”, “slower music”). Claude edits, re-renders, and sends v2.
- Without Telegram, approve on the dashboard's **Video drafts** page (or click the *Approval* node on Video generation), or run `cli approve <eNN>`. Every approval also uploads a private copy to YouTube when you're signed in.

Nothing is ever published without your approval, and comment replies are never posted unless you press Post (or set `reply.autoPost`).

## 4. Recovering a failed run

A failure stops the run, records `failed` and a log line in `backend/data/runs/<date>.json`, and sends a Telegram message with the step, the error, the fix command and how to resume.

1. `cli status` shows where it stopped and the last log lines (the dashboard shows the same).
2. Fix the cause. Common ones:
   - *Claude Code isn't signed in* → run `claude`, `/login`.
   - *YouTube login missing* → `cli login`.
   - *quota* → wait for the daily reset (midnight Pacific time).
   - *render / temp-folder errors* → just retry.
3. `cli run` resumes from the failed step; finished steps are skipped. To redo a step that "worked" but looks wrong: `cli step <name>`.
4. Steps are idempotent: re-running never uploads twice or duplicates hook-bank entries.
5. A crash leaves `backend/data/run.lock`; it is cleared by itself when its process is gone (or after 2 hours), so just `cli run`.

## 5. Remote access: tunnel + Cloudflare Access

The dashboard (`npm run dashboard`: the frontend on 4789, the API on 4788) listens on `127.0.0.1` only. It has its own login with an email code once MongoDB and Gmail are set up (below), but keep Cloudflare Access in front of the tunnel too. The tunnel points at the frontend; it passes `/api` and `/media` on to the API. To open it from your phone:

1. Install `cloudflared` and log in: `cloudflared tunnel login`.
2. Create a tunnel: `cloudflared tunnel create shorts` and route a hostname: `cloudflared tunnel route dns shorts shorts.<your-domain>`.
3. Config (`~/.cloudflared/config.yml`):
   ```yaml
   tunnel: shorts
   credentials-file: <path printed by create>
   ingress:
     - hostname: shorts.<your-domain>
       service: http://127.0.0.1:4789
       originRequest: { httpHostHeader: "127.0.0.1:4789" }
     - service: http_status:404
   ```
   The frontend refuses unknown Host headers, so `httpHostHeader` is required (or list the host in `DASHBOARD_HOSTS` for the frontend). Also add `DASHBOARD_ORIGIN=https://shorts.<your-domain>` to `backend/.env` and restart `npm run dashboard`: buttons (Plan, Run, Approve, Post) only work from origins the API knows. Keys can't be shown through the tunnel (only on this computer).
4. **Before** starting the tunnel, protect it: Cloudflare Zero Trust → Access → Applications → *Self-hosted* → `shorts.<your-domain>`. Add a policy *Allow* → *Emails* → only your email, with a one-time PIN or Google login.
5. `cloudflared tunnel run shorts` (or install it as a service). Open `https://shorts.<your-domain>` and sign in through Access.

Never expose ports 4788 or 4789 directly, and never run the tunnel without the Access policy.

### Dashboard login (email code)

With MongoDB connected (`MONGODB_URI`), the dashboard can ask for a 6-digit code sent to your email. It's free through Gmail:

1. On your Google account, turn on 2-step verification, then make an app password at https://myaccount.google.com/apppasswords.
2. In `backend/.env`: `SMTP_USER=<your Gmail address>` and `SMTP_PASS=<the app password>`. Optional: `AUTH_ALLOWED_EMAILS=you@gmail.com` so only you can sign in (empty = anyone can sign up).
3. Check it: `npm run cli -- mail-test you@gmail.com`.
4. Restart `npm run dashboard`: it prints `Login: on`. Open the dashboard, type your email, then the code from the email. You stay signed in for 30 days on that browser; **Log out** is at the bottom of the sidebar.

Without MongoDB or the SMTP settings, login is off and the dashboard opens as before (it prints why).

### Several users: each with their own channel

With login on, every email is its own user with their own channel, profile, videos, ideas, comments and keys:

1. In `backend/.env`: `OWNER_EMAIL=<your login email>` (your existing data becomes yours) and `SECRETS_KEY=<random>` (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`). Optional: `ANTHROPIC_API_KEY` so Claude is billed to your API key, and `JOBS_PARALLEL` (videos made at once, default 1).
2. Google Cloud → Credentials → your OAuth client: add the redirect URI `http://127.0.0.1:4789/api/youtube/callback` (and `https://<your-domain>/api/youtube/callback` when deployed; set `YT_REDIRECT_URL` to it). If Google refuses it for a Desktop client, create a **Web application** client and use its id and secret.
3. While the OAuth consent screen is in *Testing*, add each user's Google account under **Test users** (up to 100). Opening it to everyone needs Google's verification.
4. A new user signs in, presses **Connect YouTube** on Profile, signs in to Google, and their channel fills in. Their Telegram bot (optional) goes on the Connect page.
   - Uploads go to the user's own channel even with your shared keys: the Google account they sign in with decides the channel.
   - **The site's YouTube app (E19)**: with `SHARED_YT_CLIENT_ID`, `SHARED_YT_CLIENT_SECRET` and `SHARED_YT_API_KEY` set, a user needs no keys at all: they only press Connect YouTube. Each gets a share of the site's daily quota (`YT_SHARED_UNITS_PER_USER`, default 3,000). Set up, verification and more quota: [deploy/GOOGLE-APP.md](deploy/GOOGLE-APP.md).
   - Optionally, a user can enter **their own Google app** (Profile → Connections → YouTube → Advanced): a Web application OAuth client with the redirect URI shown there, plus an API key. Their own keys replace yours for them only: they get their own quota, and they are a test user of their own project, so they don't need you to add them.
5. `cli tick` now goes through every user.

### Deploy to Google Cloud (E15)

One VM runs everything in Docker; GitHub Actions deploys every green push to `main`. Videos go to Cloud Storage and are deleted one day after they're done.

1. `gcloud auth login` as the owner account, create a project and link billing (console).
2. Copy `deploy/prod.env.example` to `deploy/prod.env` (git-ignored) and fill it: your MongoDB URI, SMTP, `OWNER_EMAIL`, `SECRETS_KEY`, `ANTHROPIC_API_KEY`, the Google keys.
3. `PROJECT=<project-id> bash deploy/setup-gcp.sh`: APIs, bucket, Artifact Registry, service accounts, secret, static IP, VM, keyless GitHub access, and the repository variables. It prints the site, e.g. `https://34-1-2-3.sslip.io`.
4. Allow the VM's IP in MongoDB's Network Access; add `https://<site>/api/youtube/callback` to the OAuth client.
5. Merge to `main` (or run the **Deploy** workflow by hand). Changing a secret: edit `deploy/prod.env`, run step 3 again (it adds a new version), then re-run Deploy.
6. Your own domain (S15.8; live: https://lets-gosocial.com): at your DNS host point `A @` to the VM's static IP (no `AAAA`) and `CNAME www` to the domain; set the repository variables `SITE=<domain>` and `SITE_ALIASES="www.<domain>, <old-ip>.sslip.io"` (each gets a certificate and redirects to `SITE`); add `https://<domain>/api/youtube/callback` to the OAuth client; re-run Deploy.

## 6. Rotating keys

| Secret | Rotate | Then |
|---|---|---|
| `YT_API_KEY` | Cloud console → Credentials → the key → *Regenerate*, or create a new one and delete the old | Update `backend/.env` |
| `YT_CLIENT_SECRET` | Cloud console → the OAuth client → *Add secret*, then disable/delete the old one | Update `backend/.env`, delete `backend/data/youtube-token.json`, run `cli login` |
| YouTube access | myaccount.google.com → Security → Third-party access → remove the app | `cli login` again |
| `TELEGRAM_BOT_TOKEN` | @BotFather → `/revoke` (or `/token`) | Update `backend/.env`; the chat ID stays the same |
| Claude Code | `claude` → `/logout`, `/login` | Nothing else |

After any change: `cli status` to confirm, and make sure `backend/.env` is still untracked (`git status` must not list it).

## 7. Files

- `backend/data/` (git-ignored): run files, collections (`posted.json`, `hook-bank.json`, `lessons.json`, …), tokens, logs. Back it up; don't commit it.
- `archive/<year>/<eNN-slug>/`: the master MP4, cover, script, metadata, fact check and stats. Keep this inside a Google Drive synced folder.
- `backend/video/out/`: renders and contact sheets (git-ignored; `cleanup` trims old ones).
