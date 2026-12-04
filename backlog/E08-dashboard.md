# E8 · Dashboard

[← Backlog](../backlog.md)

**Phase:** 7 · **Goal:** Node graph + channel page · **Milestone:** Matches the prototype

Prototype to match: https://claude.ai/artifact/J7TTGgdkMxHC9UCjXg8MZL · Mockups: https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1

### S8.1 Dashboard server
Status: done (2026-12-04) · Depends on: S1.5
- [x] `dashboard/server.ts` on `127.0.0.1:4777`: `GET /` (HTML), `GET /api/state?date=`, `POST /api/cmd?c=plan|run|tick`, `POST /api/approve?ep=`, `GET /media?p=` (only files under `video/out`, `archive`, `data`; range requests for video)
- [x] Commands spawn the CLI in the background; a command already running returns 409
- [x] `dashboard` CLI command starts it and opens the browser (unless `NO_OPEN=1`)

### S8.2 Pipeline node graph
Status: done (2026-12-04) · Depends on: S8.1
- [x] Port the prototype's graph: nodes and edges arrays, SVG Bézier wires, groups, pan/zoom/fit, status classes, live wire
- [x] Polls `/api/state` every 2 s; date picker for past runs; Plan/Run/Tick buttons (Run asks for confirmation: it's the expensive one); connection pills (YouTube key, YouTube login, Telegram)
- [x] Approve button in a node panel also triggers a tick

### S8.3 Node detail panels
Status: done (2026-12-04) · Depends on: S8.2
- [x] Clicking a node shows its data: outliers (links), hook bank, topic, script lines, fact-check flags and sources, style, contact sheet, video player, metadata, approval button, YouTube link, replies, verdicts, lessons
- [x] All text rendered escaped

### S8.4 Channel profile and KPIs
Status: done (2026-12-04) · Depends on: S8.1, S7.2
- [x] Profile card from `config.json` (name, handle, genre, what every video does, audience, format, schedule, keyword)
- [x] Four numbers: my normal, subscribers in 28 days, hits and flops in the last checked videos, next upload

### S8.5 Channel section
Status: done (2026-12-04) · screenshot check pending · Depends on: S8.4
- [x] Views-per-Short chart with median and 3× lines; "what's working" by hook type and style with video counts; every-Short table; "needs you" list
- [x] Data only from local snapshots, never live YouTube calls

### S8.6 Replies page
Status: done (2026-12-04) · Depends on: S8.1, S7.5
- [x] Draft list with Post, Rewrite, Skip (as in mockup screen 7); Post calls S7.6
