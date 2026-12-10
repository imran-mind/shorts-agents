# E32 · Recording Studio: your recording, animated (issue #16)

[← Backlog](../backlog.md)

**Phase:** 29 · **Goal:** a creator uploads a recording of themselves and gets a polished animated video over their **real voice**: scenes, captions and music in time with every word · **Milestone:** an English and a Hindi talking-head recording each become a draft the creator would post

**Codebase findings.** An episode renders from three files: its script lines, its word timing (`video/src/timing/<id>.json`) and its scene plan, plus the voice WAV (`video/public/voice/<id>.wav`). `voice.py` makes the timing for a generated voice. A transcription with word timestamps produces exactly that shape for a recorded voice. So a recording goes through the same scene planner, Pro Editing Engine (E31), render, frame check, cover, approval and publishing as any video, with two steps fewer: no writing, no voice. Jobs, the one-video line, the daily quota, costs and Video drafts are reused unchanged. The Creator Avatar (#14) is not built, so picture-in-picture and mixed cut wait for it.

**Transcription.** OpenAI's audio transcription with `whisper-1`, the model that returns **word-level timestamps** (`timestamp_granularities[]=word`). It takes Hindi (written in Devanagari), English and mixed speech (language "auto"), and costs $0.006 a minute. It is called with `fetch` + `FormData`, with no SDK and no new tool (`lib/transcribe.ts`). Its model, price and key live in `config/features.yml` (`audio.transcribe`). Before relying on it for long Hinglish clips, the owner should compare it with Sarvam's speech-to-text (good for Indian languages; word timing not checked) and Deepgram (word timing; a new account).

### S32.1 The Recording Studio page
Status: done (2026-12-10)
- [x] A "Recording Studio" menu entry (microphone icon, after Create) at `/dashboard/studio`, behind the login like every page, and under More on phones. Hidden with `sections.recordingStudio: false`, which also makes its routes answer 404.
- [x] An upload area, "How it works" (Upload → We animate it → Review & publish) and "Your recordings" (the user's Recording Studio videos with their stage and progress, each opening its workflow).

### S32.2 Upload
Status: done (2026-12-10) · Depends on: S32.1
- [x] Drag and drop or file picker; MP4, MOV, WebM, M4A, MP3, WAV. The limits are shown up front: `RECORDING_MAX_MB` (default 200) and `RECORDING_MAX_MINUTES` (default 10, at most 12, because the transcription takes 25 MB).
- [x] The type and size are checked in the browser before sending. The upload shows progress and can be cancelled. The server streams it to the user's own data folder (never memory, never public) and refuses an oversized body as it arrives (413).
- [x] The language (Auto, English, Hindi) and the editing style (E31 presets) are picked before processing.
- [x] Checked first: the channel, the AI key, the transcription key, the daily quota (a recording is a new video and counts), the upload room and one job at a time.
- [ ] Resumable (chunked) uploads; retry continues where it stopped.

### S32.3 Audio extraction
Status: done (2026-12-10) · Depends on: S32.2
- [x] `ffprobe` checks the file: readable, has a sound track, 5 s up to the limit. `ffmpeg` extracts mono 16 kHz (for the transcription) and 44.1 kHz (the video's sound). A silent recording (mean below -55 dB) is refused with advice. The original is kept untouched.
- [ ] "Enhance audio" (noise reduction, de-reverb, EQ, -14 LUFS) with a before/after toggle.
- [ ] Trimming long silences, filler words and repeated takes.

### S32.4 Transcription with word timing
Status: done (2026-12-10) · Depends on: S32.3
- [x] Every word with its start and end (the creator's timing is never changed). Punctuation from the full text is put back on the words. Lines break at sentence ends (`.`, `!`, `?`, `।`), at a 0.7 s pause once a line has 6 words, or at 16 words, so each line is one scene.
- [x] The transcription's cost goes on the run ("transcribe", with the model).
- [ ] Speaker detection for podcasts.
- [ ] A transcript editor (corrections update captions and timing).

### S32.5 Scene planning from the speech
Status: done (2026-12-10) · Depends on: S32.4
- [x] The existing scene planner plans one scene per line from the creator's words. Numbers and key words get the cue at the moment they are said. The plan is the same JSON as every episode's.
- [ ] B-roll, stock clips and AI images (needs a stock or image API and its licence: the owner decides).

### S32.6 Presentation modes
Status: todo · Depends on: #14 (Creator Avatar)
- [x] Full animation: the visuals plus the creator's voice (the only mode today).
- [ ] Picture-in-picture and mixed cut with the creator's own footage (waits for the avatar's compositing); smart crop per aspect ratio.

### S32.7 The render
Status: done (2026-12-10) · Depends on: S32.5
- [x] Rendered through the Pro Editing Engine (E31): the hook punch, punch-ins on word starts, kinetic captions (Devanagari too), music ducked under the voice. Scene changes land on the voice's own word timestamps.

### S32.8 Review and regenerate
Status: done (2026-12-10) · Depends on: S32.7
- [x] The result is a video draft like any other: preview, edit, "Make it 16:9", approve, publish or schedule; Retry goes on from the failed step (`run --run`, with the recording's steps).
- [ ] Per-scene swaps and a scene list beside the player.

### S32.9 Status
Status: done (2026-12-10) · Depends on: S32.2
- [x] Stages: Uploading (the page) → Transcribing your recording → Building the video → Checking frames and rendering → Making the cover → Ready (Video drafts). The user can leave the page; a failure shows its step and Retry starts from there.
- [ ] In-app notification when it's ready (with E25's notices).

### S32.10 Cost, limits and privacy
Status: todo · Depends on: S32.2
- [x] The transcription cost is on the draft card's cost breakdown. Recordings stay in the user's private data folder; the upload and the extracted voice are deleted with the video (1 day after it's done), and an upload that never started is removed after a day.
- [ ] Minutes per plan, and "Delete this project and its files" now.
