# E6 · Publishing and archive

[← Backlog](../backlog.md)

**Phase:** 5 · **Goal:** Scheduled upload or upload pack, archived · **Milestone:** **M3:** first system-scheduled video

### S6.1 YouTube OAuth
Status: done (2026-12-04) · owner: run `login` once (browser consent) · Depends on: S2.1 · Owner: S0.3
- [x] `login` command: loopback redirect on `127.0.0.1`, opens the consent URL, saves the refresh token to `data/youtube-token.json`
- [x] Token refresh on demand; clear error if revoked
- [x] Scopes exactly: `youtube.upload`, `youtube.force-ssl`, `yt-analytics.readonly`

### S6.2 Schedule slots
Status: done (2026-12-04) · Depends on: S1.2
- [x] `nextSlot()` from `publish.schedule` + `publish.timezone`, never before `notBefore`, skipping slots already in `posted.json`, at least 30 min from now
- [x] Tests: timezone (Asia/Kolkata), taken slots, week wrap

### S6.3 Upload and thumbnail
Status: done (2026-12-04) · dormant until publish.auditPassed is true; tested against a fake YouTube · Depends on: S6.1, S6.2, S5.5
- [x] When `publish.auditPassed` is true: resumable `videos.insert` with title, description, tags, `privacyStatus: private` + `publishAt`, `selfDeclaredMadeForKids`, `containsSyntheticMedia` set honestly; then `thumbnails.set`
- [x] Idempotent: never uploads the same episode twice (checks `posted.json`)
- [x] Telegram: "Scheduled: <title> · <time>"

### S6.4 Upload pack fallback
Status: done (2026-12-04) · Depends on: S6.2, S6.5
- [x] When the audit hasn't passed or there's no login: `upload-pack.txt` (title, description, tags, pinned comment, schedule time, made-for-kids) next to the MP4 in the archive folder
- [x] Telegram: upload-pack message with the steps (as in mockup screen 6)
- [x] `posted` command records the YouTube ID after a manual upload

### S6.5 Archive
Status: done (2026-12-04) · Depends on: S5.2
- [x] `lib/archive.ts` copies MP4 + cover and writes `script.json`, `meta.json`, `factcheck.json`, `stats.json` (empty) to `archive/<year>/<eNN>-<slug>/`
- [x] Archive root from config; works when the folder is a Google Drive synced folder

### S6.6 Posted record and content map
Status: done (2026-12-04) · owner check M3 pending · Depends on: S6.3 or S6.4
- [x] `posted.json` entry: episode, title, topic, hook, hookType, style, youtubeId, postAt, archive path
- [x] Content map topic set to `made`
- [x] For any other platform in `publish.platforms` (Instagram, TikTok: not built), notify "post by hand" with the file path
- [ ] **Owner check (M3):** first video scheduled by the system (or upload pack used)
