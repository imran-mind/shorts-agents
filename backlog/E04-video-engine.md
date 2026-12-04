# E4 · Video engine

[← Backlog](../backlog.md)

**Phase:** 3 · **Goal:** Script → voiced, captioned, animated MP4 · **Milestone:** **M2:** script → MP4 in < 5 min

### S4.0 Video production guide
Status: in progress (draft written 2026-12-04; owner input from S0.2 pending) · Depends on: S0.2
- [ ] `video/PRODUCTION-GUIDE.md`: the visual rules every episode follows (scene per line, cue on a spoken word, main object visible from the first frame at ~0.05 s, art above y ≈ 1380, readable text sizes, colors per style, motion rules, what a good contact sheet looks like), written from the owner's 3 hand-made Shorts
- [x] Read by the scene planner (S4.5), frame check (S5.1) and edit loop (S5.6). The reference's equivalent was `HOW-THE-VIDEOS-ARE-MADE.txt`

### S4.1 Remotion project
Status: done (2026-12-04) · Depends on: S1.1
- [x] `video/` package with Remotion v4, all `@remotion/*` on one exact version
- [x] Composition per episode, 1080×1920, 30 fps, duration from timing data
- [x] `npx remotion studio` shows a placeholder episode
- [x] Safe area rule: art stays above y ≈ 1380 so captions are never covered

### S4.2 Voice with word timings
Status: done (2026-12-04) · Depends on: S4.1 · Owner: S0.5
- [x] `video/tts/voice.py <eNN>` reads the script lines, applies `[spoken|SHOWN]` (speaks the left side), generates WAV with Kokoro `af_heart`
- [x] Writes `src/timing/<eNN>.json`: `{ words:[{ text, shown, start, end }], lines:[{ s, e }] }` in seconds
- [x] Short pause between lines; total length reported
- [ ] Fallback: if timestamps are missing, run whisper.cpp alignment and log it (built: proportional-by-length fallback per line, reported in `fallbackLines`; whisper.cpp not installed yet)

### S4.3 Captions
Status: done (2026-12-04) · Depends on: S4.2
- [x] Caption component shows the current line with the spoken word highlighted, using `shown` text
- [x] Readable on a phone: large, high contrast, never under the art area

### S4.4 Scene library v1
Status: done (2026-12-04) · Depends on: S4.1
- [x] 6–8 reusable scene types, each a component with a Zod props schema: e.g. BigText, IconPop, TwoThingsCompare, NumberCounter, StepArrow, CutawayDiagram, QuestionCard, LoopEnd
- [x] Each scene animates in on a word cue (`at("word")`) and holds until the line ends
- [x] A gallery composition in Studio shows every scene with sample props
- [x] The scene's main object is visible from the first frame (~0.05 s), so no frame is ever empty
- [x] No brand logos; simple shapes and text only

### S4.5 Scene planner
Status: done (2026-12-04) · Depends on: S4.0, S4.3, S4.4, S3.3
- [x] `ask()` returns a scene plan: one entry per line `{ line, scene, props, cueWord }`, validated against the union of scene schemas
- [x] Episode renders from `scripts.json` + plan + timing with a generic `Episode` component (no hand-written TSX per episode)
- [x] Invalid plan → one retry with errors listed

### S4.6 Music and mix
Status: blocked (code built 2026-12-04; needs the owner's music library, S0.6) · Depends on: S4.2 · Owner: S0.6
- [x] Mood chosen from the script (via the planner output), track picked from `public/music/<mood>/` avoiding the last 3 used
- [ ] Music ducked under the voice, fade in/out, loudness consistent across episodes (ducking and fades built and tested; loudness to check with real tracks)

### S4.7 Styles as themes
Status: done (2026-12-04) · Depends on: S4.4
- [x] The 3 configured styles are themes (colors, background, optional progress bar/chapters) passed as props; no separate scene code per style

### S4.8 Contact sheet and render scripts
Status: done (2026-12-04) · Depends on: S4.5
- [x] `scripts/sheet.mjs <eNN> [n=36]` → `out/review/<eNN>.jpg` (tiled in Remotion: an `<eNN>-sheet` composition freezes the episode at n frames; Remotion's bundled ffmpeg has no select/tile filters)
- [x] `scripts/render.mjs <eNN>`: final H.264 MP4 → `out/<eNN>-<slug>.mp4`; retries once on a temp-folder error

### S4.9 Video agent (pipeline step)
Status: done (2026-12-04) · owner check M2 pending · Depends on: S4.5, S4.6, S4.7, S4.8
- [x] Assigns the next episode ID, writes the script to `video/src/scripts.json`, runs voice → plan → contact sheet
- [x] Never changes the script's words
- [ ] **Owner check (M2):** script → reviewable contact sheet + MP4 in under 5 minutes with no manual steps (measured 2026-12-04: 177 s for e01; owner to review the video)
