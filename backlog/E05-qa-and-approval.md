# E5 · QA and approval

[← Backlog](../backlog.md)

**Phase:** 4 · **Goal:** Frame check, cover, Telegram approve/edit · **Milestone:** Phone edit produces v2

### S5.1 Frame check
Status: done (2026-12-04) · Depends on: S4.9
- [x] `work()` call reads the contact sheet and plan; looks for empty, overlapping, cut-off, unreadable or mismatched scenes
- [x] Fixes by editing the plan's props (preferred) or a scene component; re-renders the sheet; max `video.maxFixRounds`
- [x] Answers `CLEAN` or `FIXED: <what>`, logged per round

### S5.2 Final render and cover
Status: done (2026-12-04) · Depends on: S5.1
- [x] Renders the MP4; records path and size
- [x] Cover still at the middle of the chosen line via `remotion still`

### S5.3 Cover + caption agent
Status: done (2026-12-04) · Depends on: S5.2
- [x] `prompts/caption.md`: title < 60 chars, 2-line description + 3–5 hashtags incl. #shorts, 8–12 tags, pinned comment (with the keyword CTA if `guideLink` set), `coverLine`
- [x] Title: curiosity gap, no clickbait lies, no ALL-CAPS words except acronyms. Description teases the twist without giving it away
- [x] Past 6 titles passed for tone; stored in `run.meta`

### S5.4 Telegram client
Status: done (2026-12-04) · owner: set TELEGRAM_CHAT_ID to your own chat (it holds the bot's ID) · Depends on: S1.2 · Owner: S0.4
- [x] `lib/telegram.ts`: `notify(text)`, `sendVideo(file, caption, buttons)` (cover image if > 49 MB), `getUpdates()` with offset persisted in `telegram-offset.json`, `answerCallback()`
- [x] Only updates from `TELEGRAM_CHAT_ID` are accepted (messages **and** button taps)
- [x] `telegram-id` command prints the chat ID
- [x] Pipeline failures now send a Telegram message (hook from S1.5)
- [x] Tests: update parsing, offset handling, foreign chat ignored

### S5.5 Approval step
Status: done (2026-12-04) · Depends on: S5.3, S5.4
- [x] Sends video + caption (title, hook, fact-check result, style, post time) with Approve / Edit buttons; marks `asked`
- [x] `tick` checks updates: Approve → `approved`; Edit button → asks "what should change?"; a text message → `editRequest`
- [x] Pipeline pauses at approval and `tick` resumes it: tick checks every run from the last 3 days that finished `cover` but not `publish`
- [x] `approve <eNN>` command works without Telegram (`approveLocally` in src/tick.ts is ready for the dashboard's button, S8)

### S5.6 Edit loop
Status: done (2026-12-04) · owner check pending (needs your TELEGRAM_CHAT_ID) · Depends on: S5.5
- [x] Edit request applied by `work()` to the plan/scenes; if words change: script updated, fact check re-run, voice re-generated
- [x] Re-render, send v2 with "what changed", ask again
- [ ] **Owner check:** typing an edit on the phone produces a new version
