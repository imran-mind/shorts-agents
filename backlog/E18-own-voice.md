# E18 · Your own voice (voice cloning with Fish Audio and Sarvam)

[← Backlog](../backlog.md)

**Phase:** 15 · **Goal:** each user can clone their own voice once, in the browser, and every later video is voiced with it instead of a bot voice · **Milestone:** a user picks Fish Audio, adds their key, reads the paragraph, and the next video speaks in their voice

Owner decisions (2026-12-07):
- **Providers:** Fish Audio (models `s3-pro-free` free and the default; `s2.1-pro`, `s3-pro` paid; the free `s2.1-pro-free` offer ended on 31 Aug 2026) and Sarvam (Bulbul, voice cloning in beta). Google and Kokoro stay.
- **What we keep:** only the provider's voice id and the consent date, in the user's settings (MongoDB). The recording goes straight to the provider and is never saved.
- **Where:** a new Audio settings section under Video settings, on the Profile page.

Owner-only, outside the code:
- A Fish Audio key (https://fish.audio/app/api-keys/) and/or a Sarvam key (https://dashboard.sarvam.ai), for the real check.

### S18.1 Voice engines in the video build
Status: done (2026-12-09) · Depends on: S17.6
- [x] `voice.py --engine fish|sarvam` voices each line with the user's cloned voice (keys from `FISH_AUDIO_API_KEY` / `SARVAM_API_KEY`, the clone id as `--voice`, the Fish model as `--model`), at 24 kHz mono, word timing estimated from pauses like Google.
- [x] `voiceArgs` picks them only with the key and a clone; otherwise the free Kokoro voice with a note that says what to do. Kokoro gets its own voice name (`kokoroVoice`).
- [x] Config: `video.engine` takes `fish` and `sarvam`; `video.fishModel` (default `s3-pro-free`); `video.clones` (provider → id, date, consent date).
- [x] Settings accept the engine and the Fish model; tests for each engine with and without a key or a clone.

### S18.2 Keys for Fish Audio and Sarvam
Status: done (2026-12-09) · Depends on: S18.1
- [x] `FISH_AUDIO_API_KEY` and `SARVAM_API_KEY` are user keys (encrypted, masked, copied once from the owner's `.env`).
- [x] Check my keys tries each with a free read call and says what to fix.
- [x] `.env.example` and `deploy/prod.env.example` list them.

### S18.3 Clone my voice: the API
Status: done (2026-12-09) · Depends on: S18.2
- [x] `POST /api/voice/clone?provider=&consent=1` takes a WAV (mono 16-bit, 20–120 s, at most 8 MB), needs consent and the provider's key, clones it at the provider, saves only the id, and deletes the previous clone.
- [x] `POST /api/voice/remove?provider=` deletes the clone at the provider and in settings.
- [x] The recording is never written to disk; ids never reach the browser (only the date).
- [x] Tests: no consent, wrong type, too short, too big, no key, success, re-clone deletes the old one, remove; the provider calls with a mocked fetch.

### S18.4 Audio settings on the Profile page
Status: done (2026-12-09) · Depends on: S18.3
- [x] An Audio settings panel under Video settings holds the voice engine and its options (the voice fields move there).
- [x] Only the chosen engine's part shows: Google's voices and key; Fish's model, key and voice; Sarvam's key and voice; nothing for Kokoro.
- [x] Fish / Sarvam: a paragraph to read, a consent box, Record with a timer and level, Stop, Play back, Use this recording; then "Cloned on …" with Record again and Remove.
- [x] One Save for the key and the engine; a blocked microphone gets a plain message.
- [x] Playwright test with Chrome's fake microphone; no sideways scroll on a phone.

### S18.5 Privacy, docs and checks
Status: done (2026-12-09) · Depends on: S18.4
- [x] The privacy page says what happens to a voice recording.
- [x] `backend/CLAUDE.md`, `frontend/CLAUDE.md`, `architecture.md`, `tech-stack.md` and the root `CLAUDE.md` describe it.
- [x] Typecheck, unit and end-to-end tests pass.
- [x] Extra: an older saved-keys record now copies the Fish Audio and Sarvam keys from .env once (`IMPORTED_BEFORE_VOICE` is a fixed list), with a test.

### S18.6 Sarvam's own voices, and a sample of any voice
Status: done (2026-12-09) · Depends on: S18.5
Owner (2026-12-09): Sarvam lists its built-in voices too (`bulbul:v4-flash`, by the video's language), and every voice can be heard before picking it.
- [x] Config `video.sarvamVoice` / `video.sarvamHinglishVoice`: a Sarvam voice for that language or `clone`; a built-in voice needs only the key.
- [x] `voice.py` voices built-in Sarvam voices with `/text-to-speech` (v4-flash, 24 kHz WAV); the cloned voice call sends JSON, as Sarvam's API expects.
- [x] `POST /api/voice/preview` plays one short sentence in the chosen voice (Google, Sarvam built-in or clone, Fish clone) on the user's own key; one at a time; kept in memory for an hour; never written to disk.
- [x] Audio settings: two Sarvam selects (English, Hinglish) with "Your voice" and the built-in voices grouped, and a Play sample button next to every voice choice and cloned voice.
- [x] Removing a Sarvam clone puts a `clone` choice back to the default voice; a new user never starts on a clone.
- [x] Unit tests, a Playwright test (pick, play sample, save) and docs.
- [x] Extra: `voice.py` sends the cloned-voice call to Sarvam as JSON (it was a form, which Sarvam's API doesn't take); Kokoro has no sample (it runs on the server) and says so.
