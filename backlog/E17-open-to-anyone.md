# E17 · Open Shorts Agent to anyone (bring your own keys)

[← Backlog](../backlog.md)

**Phase:** 14 · **Goal:** a stranger signs up, adds their own keys (YouTube app, AI, optional voice and Telegram) and makes videos on the shared server, fairly and safely · **Milestone:** a new email signs up, checks its keys, queues a video behind another user's, gets it, and can't read anything outside its own files

Owner decisions (2026-12-06):
- **Sign-up:** anyone with an email, with daily caps on new accounts and on login codes.
- **Busy server:** a video waits in a line and starts by itself; the user sees their place and can cancel.
- **Fairness:** `USER_DAILY_VIDEOS` (default 3) new videos per user per day; the owner has no limit; edits and retries don't count.
- **Safety:** lock jobs down in code (only the user's own files, no app secrets); a container per job can come later.
- Done before E17: the Google voice is a user key (E16), Kokoro without it.

Owner-only, outside the code:
- Remotion's license: free for individuals and companies of up to 3 people; a company license beyond that.
- Each user's Google app must be switched to "In production", or YouTube disconnects every 7 days (S17.2 tells them).

### S17.1 Open sign-up with daily caps
Status: done (2026-12-06) · Depends on: S16.5
- [x] With `AUTH_ALLOWED_EMAILS` empty, anyone may sign in (as today); the start-up line says "open to anyone: 50 new users a day · 400 codes a day".
- [x] `AUTH_NEW_USERS_PER_DAY` (default 50): past it, a new email gets "Sign-ups are full for today: try again tomorrow"; existing users still sign in.
- [x] `AUTH_CODES_PER_DAY` (default 400, under Gmail's ~500 a day): past it, "Login codes are paused for today: try again tomorrow".
- [x] The existing per-email and per-IP limits stay.
- [x] Tests for both caps; `.env.example`, `deploy/prod.env.example` and `tech-stack.md` list the settings.
- [x] The counters are in MongoDB (`auth_counts`, one per UTC day, gone after two days); the code cap is an atomic `$inc` under the cap, tested with requests at the same moment.

### S17.2 Setup guide and "Check my keys"
Status: done (2026-12-06) · Depends on: S17.1
- [x] Setup's YouTube step is a numbered guide:
  - create the Google Cloud project;
  - enable the YouTube Data API v3 (and the Text-to-Speech API for the voice);
  - the consent screen **switched to "In production"** (or YouTube disconnects every 7 days);
  - the OAuth client with the redirect URI (Copy button);
  - the API key.
- [x] A **Check my keys** button runs a `check-keys` job (the API itself never calls outside services). The job tests each saved key with one cheap call and prints one line per key, with what to fix:
  - YouTube API key;
  - Claude or OpenAI;
  - Google voice;
  - Telegram.
- [x] Unit tests for the checks (outside calls mocked); Playwright for the guide and the button.
- [x] The checks are free or cost 1 YouTube quota unit: the YouTube categories list, the Anthropic and OpenAI model lists, the Text-to-Speech voice list, Telegram `getMe`, and a YouTube token refresh (an expired login says to publish the app).
- [x] Also fixed a flaky e2e clean-up (two quick deletes in the ideas test).

### S17.3 A line for videos
Status: done (2026-12-06) · Depends on: S17.1
- [x] When another video is being made, Generate, plan and run join a line (in memory in the API) instead of being refused; each starts by itself when its turn comes.
- [x] `/api/state` shows the user's place ("2nd in line"), and the user can cancel their waiting video.
- [x] One waiting video per user; a scheduled day (the tick) keeps retrying on the next tick when the server is busy.
- [x] API tests (order, cancel, one per user); Playwright for the place and Cancel.
- [x] The line is fair: while anyone waits, a new video (the owner's too) joins the end; a user busy with another job keeps their place. It is re-checked every 10 s, because the scheduler's videos run in their own process. `POST /api/queue/cancel`; `/api/state.waiting`; a banner with Cancel on every page.

### S17.4 Videos per user per day
Status: done (2026-12-06) · Depends on: S17.3
- [x] `USER_DAILY_VIDEOS` (default 3): a user's new videos today (new runs) count; edits, retries and re-runs of a step don't. The owner has no limit.
- [x] Past it, Generate and the scheduled day refuse with "You've made 3 videos today (the limit is 3): it resets at midnight".
- [x] `/api/state` shows "2 of 3 videos today"; tests; the setting in `.env.example` and `tech-stack.md`.
- [x] The limit is set per user in the job env (`SHORTS_DAILY_VIDEOS`, from `envFor`). `run --new` checks it too. A scheduled day makes only what is left, and moves the rest of its ideas to the next day. A Restart starts a new video, so it counts.
- [x] Also fixed a race in S17.1's counter: the first code requests of a day arriving at the same moment could be refused.

### S17.5 Jobs locked to their own user's files
Status: done (2026-12-06) · Depends on: S17.3
- [x] Video edits and the frame check (`work()`) can read and edit only that episode's own files: no `.env`, no `data/`, no other users' episodes.
- [x] What Claude runs with holds only the system basics and the Claude key (`claudeEnv()`, an allow-list): the app's secrets (`SECRETS_KEY`, `MONGODB_URI`, `SMTP_*`) and every other key never reach it. The CLI job itself still needs MongoDB, so it keeps them.
- [x] Tests: an edit can't read `.env` or another user's files; a job's env has no app secrets.
- [x] Found by a test on throwaway files: the old plain `Read` tool let an edit read outside the video folder (`backend/.env` included).
- [x] Each episode's script is its own file: `video/src/scripts/<id>.json` (was one shared `scripts.json`; split once, 13 episodes). This changed `Root.tsx`, `remotion.mjs`, `voice.py`, the agents and the prompts.
- [x] `work()` takes `jobTools()`:
  - reads only inside `video/src`, plus this episode's contact sheet;
  - `Read(./**/eNN.*)` and `Read(./**/eNN-*)` denied for every other episode;
  - edits only to this episode's plan (and script, for an edit);
  - the shared scene library and `npx tsc` only for the owner (`SHORTS_OWNER`);
  - no `acceptEdits`.
- [x] Checked for real with `claude -p` and a non-owner's rules. Denied: `../.env`, another episode's script, a grep for another episode, editing a shared scene, editing another episode's plan. Allowed: reading and editing its own plan.

### S17.6 Privacy policy and terms
Status: done (2026-12-06) · Depends on: S17.1
- [x] Public pages `#/privacy` and `#/terms`, linked from the login page and readable without signing in:
  - what is stored (email, keys encrypted, videos deleted a day after done);
  - that each user's own Google, AI and Telegram accounts are billed and governed by those services;
  - how to delete an account.
- [x] The texts are a starting draft for the owner to review (marked so).
- [x] Playwright: both pages open signed out.
- [x] `frontend/src/pages/legal/LegalPage.tsx` renders before the login gate (`legalPageOf(hash)`, tested). Deleting an account means emailing the owner: there is no self-serve delete yet.
