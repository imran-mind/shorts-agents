# E12 · MongoDB persistence

[← Backlog](../backlog.md)

**Phase:** 9 · **Goal:** users, each user's profile + settings, and each user's videos (with their file paths) in MongoDB, so several users can later share one persistent store · **Milestone:** With `MONGODB_URI` set, settings saved on the dashboard live in MongoDB and survive a restart, and every video is listed with its paths; without it everything works from `config.json` as before

Owner decisions (2026-12-05): **MongoDB** (official `mongodb` driver), local for now, a remote URI later in `backend/.env`; this epic moves **profile, settings and videos** only (run files, ideas, hook bank, content map, lessons, posted stats and reply drafts stay JSON for now); **without `MONGODB_URI` the backend falls back to `config.json`**.

### S12.1 Driver and connection
Status: done (2026-12-05) · Depends on: S11.9
- [x] `mongodb` driver (owner-approved) and `src/lib/db.ts`, the only module that imports it: connect with a short timeout and a message that says what to do, ping, indexes; repositories for `users`, `profiles` (one per user) and `videos` (one per user and episode)
- [x] `MONGODB_URI`, `MONGODB_DB` (default `shorts_agent`), `SHORTS_USER_ID` (default `owner`) in `.env.example`; `tech-stack.md` lists MongoDB
- [x] `cli status` shows where data lives (host and database, never the URI's password) and how many videos
- [x] Tests: settings parsing, profile document round trip, unreachable database; database tests against a throwaway database when `MONGODB_TEST_URI` is set

### S12.2 Users, profile and settings in MongoDB
Status: done (2026-12-05) · Depends on: S12.1
- [x] `store.open()` at every entry point: with MongoDB, the user's profile + settings load from it (seeded from `config.json` the first time); without it, nothing changes
- [x] Saving on the dashboard (profile sections, video settings, run mode) writes to MongoDB, or `config.json` in file mode, before it answers "Saved"
- [x] `cli db export` writes the MongoDB profile back to `config.json`

### S12.3 Videos index
Status: done (2026-12-05) · Depends on: S12.2
- [x] Every save of a run with a rendered video upserts its `videos` document: title, status, version, length, cost, time to make, YouTube id, and paths (MP4, cover, contact sheet, archive folder, upload pack); a failed write is logged and never fails the run
- [x] `cli db sync` (idempotent) seeds the user and profile and backfills `videos` from every run file

### S12.4 Dashboard and docs
Status: done (2026-12-05) · Depends on: S12.2
- [x] `storage` in the API contract; Profile & settings shows where data lives
- [x] `architecture.md`, `backend/CLAUDE.md`, README and the root CLAUDE.md describe the MongoDB layer
