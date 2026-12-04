# E9 · Operations

[← Backlog](../backlog.md)

**Phase:** 7 · **Goal:** Schedule, safety, cleanup, runbook · **Milestone:** **M4:** a week runs on phone approvals only

### S9.1 Schedule command
Status: done (2026-12-04) · Depends on: S5.5 · owner turns it on with `schedule` (not installed by Claude)
- [x] `schedule` installs launchd jobs on macOS (or prints crontab lines on Linux): daily `run` at the configured time, `tick` every 30 min, logs to `data/agent.log`. Also Windows Task Scheduler (`ShortsAgent
un`, `ShortsAgent	ick`), since this machine is Windows. Time from `config.ops.runAt` (machine clock), `ops.tickMinutes`; `schedule --print` shows without installing
- [x] `unschedule` removes them

### S9.2 Usage and cost tracking
Status: done (2026-12-04) · Depends on: S1.3
- [x] Per-step cost and duration in the run file; `status` shows today, last 7 days and per-step averages; each run ends with a one-line cost summary
- [x] `AGENT_DEBUG=1` prints the cost of every Claude call as it happens
- [x] Optional `limits.dailyUsd` in config: the pipeline stops before the video step if exceeded, and notifies

### S9.3 Resilience
Status: done (2026-12-04) · Depends on: S1.5
- [x] Retries with backoff for network calls (YouTube, Telegram), not for Claude schema failures
- [x] Clear Telegram message on any failure with the step and the fix command

### S9.4 Cleanup
Status: done (2026-12-04) · Depends on: S6.5
- [x] `cleanup` (run weekly by tick): deletes render temp files, contact sheets older than 14 days, research screenshots older than 30 days, raw voice WAVs of archived episodes
- [x] Never touches `archive/` masters or `data/*.json`

### S9.5 Runbook
Status: done (2026-12-04) · owner check M4 pending · Depends on: all
- [x] `README.md`: setup from zero, every command, how to approve, how to recover a failed run, tunnel + Cloudflare Access steps, how to rotate keys
- [ ] **Owner check (M4):** one full week runs with only phone approvals

### S9.6 Indian male voice
Status: done (2026-12-04) · Depends on: S3.2
- [x] Samples sent to the owner (Kokoro hm_omega/hm_psi, Google en-IN Chirp3-HD and Neural2); owner picked Google **Chirp3-HD Fenrir**
- [x] `voice.py --engine google`: per-line synthesis, silence trimmed, word timing from pauses matched to punctuation; normal speed, no music
- [x] Config `video.engine` / `video.voice` / `video.kokoroVoice`; a missing `GOOGLE_TTS_API_KEY` falls back to Kokoro with a log line
- [x] e02 re-voiced and re-rendered, preview sent to Telegram
- [ ] **Owner check:** the Fenrir e02 sounds natural and the captions stay in sync

### S9.7 Profile settings: language and length
Status: done (2026-12-04) · Depends on: S8.4, S9.6
- [x] Dashboard profile card: **Video language** (English / Hinglish) and **Video length** (10–170 s presets) dropdowns, saved to `config.json` via `POST /api/settings` (validated, origin-checked)
- [x] Word and line limits and the twist line derived from the length (`scriptShape`); the script step pins language + length on the run, so fact check, video, cover and edits match
- [x] Every content prompt gets the language rule (Hinglish = Roman script, tech terms in English); replies answer in the commenter's language
- [x] Hinglish voice samples sent (en-IN Fenrir, hi-IN Fenrir / Orus / Charon); real Claude check: Hinglish 30 s script, 84 words, fact check pass
- [x] Owner picked the Hinglish voice: hi-IN Chirp3-HD Fenrir (`video.hinglishVoice`)
- [ ] **Owner check:** make one Hinglish video
