# E2 · Research

[← Backlog](../backlog.md)

**Phase:** 2 · **Goal:** Find outliers and my channel's normal · **Milestone:** Outlier list with real numbers

### S2.1 YouTube read client
Status: done (2026-12-03) · Depends on: S1.2 · Owner: S0.3
- [x] `lib/youtube.ts` (read part): `channelByHandle`, `uploadsPlaylist`, `lastUploads(playlistId, n)`, `videoStats(ids)` (batches of 50), `search(query, { shorts: true })`
- [x] ISO 8601 duration parser; Shorts filter `seconds <= research.maxSeconds`
- [x] Quota-aware: daily cache in `data/cache/youtube-<date>.json` keyed by request; a counter of units used today shown by `status`
- [x] Clear error when `YT_API_KEY` is missing; research falls back to "no outliers today"
- [x] Tests (recorded fixtures, no network): duration parsing, batching, cache hit

### S2.2 My channel's normal
Status: done (2026-12-03) · Depends on: S2.1
- [x] Reads my handle from config, fetches my last N Shorts, writes `channel-stats.json` `{ date, median, shorts:[{id,title,views,multiple}] }`
- [x] Median uses the same function as outliers (`lib/stats.ts`), tested with odd/even counts and empty input
- [x] Works with 0 videos (new channel): median `null`, strategy told "no history yet"

### S2.3 Outlier discovery
Status: done (2026-12-03) · Depends on: S2.1, S2.2
- [x] For each `research.searches` query: find Shorts, collect their channels; plus `research.channels` and `discovered-channels.json` entries with `keep !== false`
- [x] For up to `research.maxDiscover` new channels per run + all kept channels: last `lastN` Shorts → median → outliers with `views >= outlierMultiple × median`
- [x] Skip channels with a median under 50 views; drop topics already `made` in the content map (fuzzy title match)
- [x] Output `run.outliers` sorted by multiple (max 15), each `{ id, url, title, channel, views, channelNormal, multiple }`
- [x] New channels appended to `discovered-channels.json` with `why` and `found` date
- [x] Tests: outlier math, dedupe, made-topic filter

### S2.4 Off-topic filter
Status: done (2026-12-03) · Depends on: S2.3, S1.3
- [x] One `ask()` call labels each outlier `onTopic` for my niche (vlogs, unboxings, memes → false) with a short note
- [x] Off-topic outliers dropped and counted in the log

### S2.5 Browser research mode (optional)
Status: todo · Depends on: S2.3
- [ ] `research.mode: "browser"` runs Claude with `@playwright/mcp` (pinned) headless and isolated, prompt in `prompts/research.md`, screenshots saved to `data/research-shots/<date>/`
- [ ] Rejects cookie dialogs, never signs in; outputs the same shape as S2.3
- [ ] Config: `research.mode` (`api` | `browser`), `research.showBrowser`, `research.maxPages` (≈14 page visits); one screenshot per page, including my own channel's Shorts tab
- [ ] Trust the channel medians it measured over any per-outlier number it reports (guards against misread view counts)
- [ ] Only built if the owner asks (API mode is the default; the reference defaulted to browser mode)

### S2.6 Genre-guided research
Status: done (2026-12-05) · Depends on: S2.4
- [x] The user's genre is worked out from their own channel (profile + their own recent Short titles), checked in code, saved per user and rebuilt only when the profile changes or weekly (a new upload alone doesn't rebuild it); nothing about the genre is hard-coded
- [x] Searches: the owner's typed topic first, then the genre's searches, then `research.searches`; recent Shorts only (`research.recentDays`, 180)
- [x] A channel is learned from only if at least half of its recent titles fit the genre (one Claude call labels titles, the share is computed in code); off-genre channels are saved `keep: false` and checked again only if the genre changes; channels the owner lists are never gated
- [x] Outliers: recent only, checked against the genre (its subjects and what it is not); with a topic, the topic's own search hits that beat their channel's normal come first
- [x] Live logs show the genre, each search, each channel's fit and each outlier
