# E42 · Bring your own script (issue #112)

[← Backlog](../backlog.md)

Status: **in progress** (Phase 1 built 2026-12-20 on `feature/paste-own-script`, PR #114; Phase 2 built 2026-12-20 on `feature/bring-your-own-script-phase-2`; owner review pending). Epic issue: imran-mind/shorts-agents#112.

Goal: in Create, the creator can paste their own script (up to 120 seconds). The AI doesn't write it: a fact check reports on
it (never rewrites it), then the video is made from their exact words. Phase 1 = Stories 1, 2, 4, 5 (fact check report-only).

## Stories

### S42.1 · Script input in Create
Status: in progress (2026-12-20: toggle "Write with AI" / "Use my own script", text area, title, language auto-detect or pick, draft autosaved in the browser, HTML stripped, Devanagari kept. Mobile polish and per-video settings beyond the saved ones are later)
- [x] Toggle at the top of Create: Write with AI · Use my own script (`frontend/src/pages/create/CreatePage.tsx`, `OwnScriptFields.tsx`)
- [x] Large text area, optional title, language (English / Hinglish, auto-detected)
- [x] Paste keeps line breaks, strips HTML, supports Devanagari (`backend/src/lib/ownscript.ts` `cleanScriptText`)
- [x] Drafts autosave in this browser (`shorts-agent.own-script.v1`)
- [ ] Per-video layout / template pickers (Create uses the saved settings, as E39 decided)
- [ ] Mobile check of the text area (E27)

### S42.2 · 120-second limit with live estimate
Status: in progress (2026-12-20: live estimate with colors and the Create block; the server checks too. Shorten with AI and the after-audio speed-up / pause are later)
- [x] Live "≈ N sec / 120 sec max · words" with green ≤ 100 s, amber to 120 s, red over (`frontend/src/lib/ownScript.ts`)
- [x] Over 120 s: Create disabled with the message; under 10 s rejected kindly
- [x] Server-side check on the API and in the run (`ownscript` step)
- [ ] "Shorten with AI" with side-by-side changes (the user must accept)
- [ ] After audio: speed up to 1.1×, else pause and ask (never cut words silently)
- [ ] Calibrate words-per-minute from real TTS output (E42 Phase 3)

### S42.3 · Fact check of the user's script
Status: in progress (2026-12-20, Phase 2: the run pauses for the creator's decision on each flagged claim, with a review screen and a per-video setting. Not yet checked: opinion lines are not excluded from the check, and the draft card has no fact-check badge)
- [x] The fact check runs on the pasted script, reports flags and sources, and never changes a line without the creator's choice (`agents/factcheck.ts`)
- [x] Per-claim review screen: Accept suggested fix / Keep my version / Edit (`pages/runs/FactReview.tsx`, `POST /api/factcheck/review`)
- [x] Setting "Pause for review if issues are found" on Create (default on; off: the video goes on, the report is on the draft). Waiting shows as "your turn" on the fact-check step (`run.factReview.status` = `waiting`); the epic's `awaiting_user_review` is this status
- [ ] Opinion and personal lines are not checked; sensitive topics use the safety guidance

### S42.4 · Straight into video creation
Status: in progress (2026-12-20: ownscript → factcheck → safety → style → video → framecheck → cover → approval → publish; the narration is the user's exact script; title is theirs or from the first line)
- [x] The pipeline skips Research, Hooks, Strategy and AI Script for own-script runs (`cli.ts` `OWN_PIPE`)
- [x] The template still sets visuals and style; the script's wording is untouched
- [x] Captions use the script text (the video step's own timing)
- [ ] Description and tags generated from the script for the download pack (cover writes the title/caption from the script today)

### S42.5 · Workflow view, cost, quota and other integrations
Status: todo
- [ ] Workflow node "Script (provided by you) ✓"; Research and AI Script shown as Skipped
- [ ] Cost line "Fact-check cost"; no Research or Script cost
- [ ] Resume from a failed node works for the stored script (covered by the existing checkpoints) — check on a real run
- [ ] A user-written script counts as human input in the safety score; moderation runs on pasted text

### S42.6 · Analytics
Status: todo
- [ ] New Relic events: OwnScriptSubmitted, ScriptShortenedWithAI, FactCheckCompleted, FactCheckFixAccepted / Rejected; `creationMode` on video events (`backend/src/lib/events.ts`, `docs/observability/events.md`)
