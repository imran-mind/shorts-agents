# E22 · Video layout: 9:16 Reel or 16:9 Desktop (issue #19)

[← Backlog](../backlog.md)

**Phase:** 19 · **Goal:** a creator picks the format of their videos (9:16 vertical for Shorts, Reels and TikTok, or 16:9 horizontal for YouTube and the web) and every part of the video is laid out for it, never cropped or stretched · **Milestone:** the same script renders as a 1080×1920 reel and a 1920×1080 desktop video, each with its art, captions and motion designed for its frame

How it fits (findings, 2026-12-10):
- Before E22 every video was 1080×1920, hard-coded in `backend/video/src/layout.ts` (canvas, art area, caption band, margins), read by the scene kit, captions, overlay, contact sheet and compositions.
- Videos are animated scenes from the scene library plus captions: there is no B-roll, stock image or AI-generated visual, no creator avatar (issue #14), no Recording Studio (issue #16) and no Pro Editing Engine (issue #15) yet. Criteria about those wait for those features (S22.5, and the notes below).
- **One config:** `backend/src/lib/layouts.ts` (no imports) holds each layout's size, safe areas, caption sizes and line limit, art scale and motion. The backend, the dashboard (via `/api/state`) and the video engine read it. A new format (1:1, 4:5) = one entry there and its id in `LAYOUT_IDS` (+ the contract's `VideoLayoutId`).
- **Backward compatible:** `video.layout` defaults to `reel`; a script file or run without a layout is a reel; reel frames render as before (checked pixel by pixel against main).

### S22.1 Layout selection in Video settings
Status: done (2026-12-10) · Depends on: S21.6
- [x] Profile → Video settings has a "Video layout" radio group of two cards (not a dropdown): a phone or monitor frame, "Reel 9:16" / "Desktop 16:9", the resolution and the platforms each suits; arrow keys move the choice.
- [x] The chosen card is highlighted; new users and every existing user default to Reel 9:16, what the app always made (`video.layout`, default `reel`).
- [x] Saved with the other video settings (`POST /api/settings` `layout`, MongoDB or config.json); the Format line says "explainer video, 16:9" for desktop.

### S22.2 Per-video override on Create
Status: done (2026-12-10) · Depends on: S22.1
- [x] Create → Make a video now shows a Reel 9:16 / Desktop 16:9 toggle, pre-filled from the default.
- [x] `POST /api/generate` takes `layout` → `run --new --layout <id>`; the video step pins it on the run (`run.layout`) and the episode's script file, so edits and re-renders keep it.
- [x] Each draft card shows a small "9:16" / "16:9" badge (`DraftItem.layout`; older videos: 9:16).
- Recording Studio (uploaded recordings) doesn't exist yet (issue #16): it takes the same toggle when it's built.

### S22.3 Format-aware rendering
Status: done (2026-12-10) · Depends on: S22.1
- [x] Each composition is the exact size of its episode's layout (1080×1920 or 1920×1080); the contact sheet's tiles and the cover still follow it.
- [x] Scenes are laid out per layout, never cropped or stretched: on 16:9 the art area is wider and shorter, stacked scenes keep a readable width, and IconPop, QuestionCard and Compare put their parts side by side.
- [x] Motion (drift, background pan) is scaled per layout (`motion`).
- B-roll, images and AI visuals don't exist in the engine yet; when they come they must be requested in the layout's orientation (or smart-cropped with the subject in frame, never stretched). The Pro Editing Engine (issue #15) takes the layout as an input when it's built.

### S22.4 Captions and safe areas per layout
Status: done (2026-12-10) · Depends on: S22.3
- [x] Safe areas (art, caption band, margins, overlay) are defined per layout in `lib/layouts.ts`.
- [x] 9:16: captions in the lower middle, clear of the Shorts/Reels/TikTok top bar, right-hand buttons and bottom title area (unchanged from before); 16:9: bottom centre in the lower third, standard size; both at most 2 lines.
- Devanagari: captions today are English or Hinglish in Roman script, so there is nothing in Devanagari to wrap; re-check both layouts when a Hindi-script video language arrives.

### S22.5 Creator avatar placement per layout
Status: blocked (needs the creator avatar, issue #14) · Depends on: S22.4
- [ ] 9:16: avatar at the bottom (centre or a corner), captions moved above it automatically.
- [ ] 16:9: avatar in the bottom-left or bottom-right corner, smaller.
- [ ] Avatar size and position defaults per layout in `lib/layouts.ts`; the user's avatar settings still apply.

### S22.6 Preview in the right frame
Status: done (2026-12-10) · Depends on: S22.2
- [x] Video drafts plays a 9:16 video in a tall, phone-shaped frame and a 16:9 one wide; the cover thumbnail has the video's shape.
- [x] On a phone the 9:16 player fits the screen height and the 16:9 player the width.
- [ ] Optional: a safe-area overlay toggle on the 9:16 preview showing where the platform's buttons sit (not built).

### S22.7 Switch a finished draft to the other layout
Status: done (2026-12-10) · Depends on: S22.3
- [x] A video waiting for a decision can be switched to the other layout ("Make it 16:9" / "Make it 9:16" on its draft card; `POST /api/relayout?ep=`; `relayout <eNN> <layout>`): the script, voice, timing, music and scene plan are reused (the scenes lay themselves out for either frame, so there is no re-plan and no AI cost), and the contact sheet, MP4 and cover are rendered again in the new frame. The hashtags follow the layout (#shorts only on a reel). It comes back as the next version for approval, like an edit; a failed render leaves the waiting version as it was.
- [x] A confirmation with the estimated render time and cost first ("about 3 min, no AI cost": roughly twice the video's length plus a minute).
- [ ] Optional: "Export both formats" makes a second render linked to the same draft (not built).
- Only while the video waits for a decision (not while it's being edited, once approved, on YouTube, or deleted); dashboard only, no Telegram button.

### S22.8 Publishing a 16:9 video as a regular YouTube video
Status: done (2026-12-10) · Depends on: S22.2
- [x] A 16:9 video's title, hashtags and caption don't claim it is a Short: the caption prompt asks for a regular YouTube video and never #shorts; `checkMeta` refuses #shorts/#short (a reel still must have #shorts) and `tidyMeta` drops it, and a "shorts" search tag, without a retry. Each layout says whether it is a Short (`short` in `lib/layouts.ts`).
- [x] Its cover is a 16:9 thumbnail (the cover still comes from the episode's own composition).
- [x] Its links are watch links (`videoLink`), and its upload pack doesn't say "Shorts".
