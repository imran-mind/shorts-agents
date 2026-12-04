# Appendix: coverage of the reference repo

[← Backlog](../backlog.md)

Every feature of https://github.com/Amanshakya-code/BitsLogicReelAutomation (checked at its 30 Nov 2026 commit) and where it lives here. **Kept** = same behaviour; **Changed** = deliberate difference; **Not public** = the reference's private video engine, rebuilt by us.

| Reference feature (file) | Here | Status |
|---|---|---|
| CLI commands `run`, `plan`, `step`, `tick`, `approve`, `replies`, `analytics`, `seed`, `status`, `login`, `telegram-id`, `schedule`, `dashboard`, `run --new` (`agent.mjs`) | S1.5, S5.4, S6.1, S8.1, S9.1 | Kept |
| Resumable daily run file, extra runs `-2`, `-3`, notes, `mark` (`lib/store.mjs`) | S1.2 | Kept (+ atomic writes, lock) |
| `.env` optional keys with manual fallbacks | S1.1, CLAUDE.md rule 8 | Kept |
| `ask()` lean calls with `--system-prompt`, `--tools`, `--json-schema`; `work()` with `acceptEdits` + allowed tools; cost log, `AGENT_DEBUG` (`lib/llm.mjs`) | S1.3, S9.2, tech-stack.md | Kept (+ Zod validation) |
| Research: browser mode via `@playwright/mcp` with screenshots, `maxPages`, `showBrowser`, own channel step 0, discovered channels, trust measured medians | S2.2, S2.3, S2.5 | **Changed:** API mode is default, browser optional |
| Research: API mode, last N uploads, Shorts ≤ 180 s, median, ≥ 3× outliers | S2.1–S2.3 | Kept |
| Off-topic outliers dropped (`onTopic`) | S2.4 | Kept |
| Hooks → hook bank + content map `proven`; no repeats of the last 40 | S3.1 | Kept |
| Strategy rules incl. "our own performance" and "invent if nothing fits" | S3.2 | Kept |
| Script: random top-5 hook, production rules, markup, lessons | S3.3 | Kept (+ code validator) |
| Fact check: web search, major/minor, revision rules, max 2 rewrites | S3.4 | Kept |
| Style rotation (box-world / neon / chapters flags) | S3.5, S4.7 | Kept |
| `seed` with made + proven topics | S3.2 | **Changed:** seeds my made videos; proven topics come from research, not a hard-coded list |
| Video build by Opus writing TSX per episode in `tech-shorts`, guided by `HOW-THE-VIDEOS-ARE-MADE.txt` | S4.0–S4.9 | **Changed:** scene library + scene plan; Opus only for fixes. Not public |
| Voice: Kokoro `af_heart`, phonemizer check (`make-voice.mjs`) | S4.2 | Not public → Python `kokoro` with word timings |
| Music: generated per episode with a seed (`make-audio.mjs` MOODS) | S4.6 | **Changed:** licensed track library |
| Contact sheet (`sheet.mjs <ep> 36`), render with one retry (`render.mjs`) | S4.8 | Kept |
| Frame check: fresh Claude, criteria list, max fix rounds, then render | S5.1, S5.2 | Kept |
| Cover still at the middle of the chosen line; caption rules; pinned comment with keyword CTA | S5.2, S5.3 | Kept |
| Telegram: video + Approve/Edit buttons, > 49 MB → cover image, text reply = edit, failure notify, local approve file (`lib/telegram.mjs`) | S5.4, S5.5 | Kept (+ persisted offset, chat-ID check on buttons) |
| Edit loop: apply edit, re-voice if words changed, typecheck, sheet, render, ask again | S5.6 | Kept (+ re-run fact check when words change) |
| Tick: resume runs from the last 3 days awaiting approval/publish; replies; analytics | S5.5, S7.1, S7.5 | Kept |
| Publish: scheduled upload, thumbnail, one video per day after `notBefore`, manual upload queue without login, other platforms "post by hand" | S6.2–S6.6 | **Changed:** schedule slots (Mon/Wed/Fri) instead of one fixed daily time; archive folder added |
| OAuth desktop flow with refresh token; scopes upload, force-ssl, analytics (`lib/youtube.mjs`) | S6.1 | Kept |
| Replies: last 7 videos, skip already-replied, voice sample, keyword → guide link, drafts unless `autoPost` | S7.5, S7.6 | Kept |
| Analytics after N days: Analytics API metrics or public views without login; hit → remix, flop → lesson | S7.1–S7.4 | Kept (+ day 1/7/30 snapshots) |
| Dashboard: node graph, groups, live wires, node drawers, date picker, key pills, Plan/Run/Tick, Run confirm, approve → tick, media with range requests, auto-open browser (`lib/dashboard.*`) | S8.1–S8.3 | Kept |
| — | S8.4–S8.6 | **Added:** channel profile, KPIs, channel section, replies page |
| Windows Task Scheduler: daily 06:00 run + 30-min tick | S9.1 | **Changed:** launchd / cron |
| Documented limits: Private until audit, no Instagram/TikTok yet, no YouTube DMs, replies drafted by default | prod-vision.md §10, S6.4, S7.5 | Kept |
