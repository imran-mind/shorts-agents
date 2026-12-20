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

Owner (2026-12-09): the user picks the language they record in (English, Hindi; more later), separate from the video language. Hindi is read in Devanagari, not Roman Hinglish, so the clone hears real Hindi sounds. The language goes to the provider and is saved with the clone. The Hindi paragraph below was approved by the owner on 2026-12-09.

### S18.7 Recording language: the scripts and the API
Status: done (2026-12-09) · Depends on: S18.6
- [x] `backend/src/lib/clonescripts.ts` (no imports): `CLONE_LANGUAGES` array `{ code: "en-IN" | "hi-IN", label, script: "Latin" | "Devanagari", htmlLang: "en" | "hi", paragraph }`; adding a language is one entry. `CLONE_PARAGRAPHS` leaves `voices.ts` (the Roman Hinglish paragraph goes; Hinglish users read Hindi).
- [x] The Hindi paragraph is in Devanagari, 30–60 s, gender-neutral, with the aspirated (ख घ छ झ ठ ढ थ ध फ भ), retroflex (ट ड ण ड़) and nasal (ं ँ) sounds, every vowel sign, a question and an exclamation:
  > नमस्ते! यह मेरी अपनी आवाज़ है, ताकि मेरे वीडियो बिल्कुल मेरे जैसे सुनाई दें। हर सुबह की शुरुआत अदरक वाली चाय से होती है: खिड़की खुलती है, ठंडी हवा आती है, और थोड़ी देर सब शांत रहता है। फिर लैपटॉप खुलता है और पता चलता है कि रात में क्या टूट गया। कभी झटपट ठीक हो जाता है, तो कभी पूरी दोपहर गड़बड़ ढूँढने में निकल जाती है। क्या आपने कभी सोचा है कि एक छोटा-सा बटन दबाने पर जवाब आने में तीन सेकंड क्यों लगते हैं? अक्सर इसका कारण सामने ही छिपा होता है: धीमा डेटाबेस, भूला हुआ कैश, या बहुत दूर बैठा सर्वर। आज इसे धीरे-धीरे, सच्चे आँकड़ों और आसान उदाहरणों के साथ समझते हैं। घबराइए मत, यह जितना कठिन लगता है, उतना है नहीं! तो चलिए, शुरू करते हैं। सुनने के लिए धन्यवाद!
- [x] `POST /api/voice/clone?…&lang=en-IN|hi-IN`: any other value → 400 "Pick a recording language"; Sarvam gets it as `language`; Fish gets that language's paragraph as `texts`.
- [x] `video.clones[provider]` gains `language` (default `"en-IN"`, so saved clones still load); `/api/state` shows `{ at, language }` per clone and `cloneLanguages` (code, label, script, htmlLang, paragraph) instead of `cloneParagraphs`.
- [x] Tests: a Hindi clone sends `hi-IN` to Sarvam and the Devanagari text to Fish and saves `language`; a bad `lang` is refused; an old clone record without `language` parses as `en-IN`.
- [x] Extra: until S18.8 adds the dropdown, the recording screen reads in Hindi for a Hinglish channel and English otherwise (`recordingLanguage` in `frontend/src/lib/voice.ts`), so the dashboard works on the new API.

### S18.8 Recording language: the dropdown and the Hindi script on screen
Status: done (2026-12-19, issue #87) · Depends on: S18.7
- [x] A "Narration language" select (`#a-clone-lang`) above Record, filled from `cloneLanguages`; the script (`#a-para`) changes with it and carries `lang="hi"` / `lang="en"`.
- [x] Devanagari shows in Noto Sans Devanagari (self-hosted like the other fonts: `public/fonts/noto-sans-devanagari.woff2`, `ui/fonts.css`), a little larger and with more line height.
- [x] Default: the last pick (`localStorage`), else the language of this provider's one clone, else Hindi for a Hinglish channel and English otherwise.
- [x] Changing the language after a recording shows a warning (`#a-lang-warn`) with Record again; Use this recording stays off until the recording and the script match (or the user switches back). The select is off while recording or sending.
- [x] "Cloned on … · Hindi" shows the clone's language; the upload sends the chosen code.
- [x] Unit tests for the helpers (`defaultCloneLanguage`, `canClone` with a mismatch); Playwright: pick Hindi → Devanagari script → record (fake microphone) → change language warns → switch back → the upload sends the picked `lang` (`en-IN`). The English flow's test still passes.
- [x] Docs: `backend/CLAUDE.md`, `frontend/CLAUDE.md`, the config shape in `tech-stack.md` (`video.clones[].language`).

### S18.9 One cloned voice per language (issue #87)
Status: done (2026-12-19) · Depends on: S18.8
Owner (2026-12-19): keep one voice per language (Fish holds many models per account), not one that replaces the other.
- [x] `video.clones[provider][language] = { id, at, consentAt }`; a clone saved before (one per provider, S18.7's `language`, none = English) loads under its language (`migrateClones` in the schema), so no clone is lost and nothing needs a migration script.
- [x] `POST /api/voice/clone` replaces (and deletes at the provider) only the clone in that language; `POST /api/voice/remove?lang=` deletes one language (no `lang`: all, as before). `/api/state` shows `clones[provider][language] = { at }`.
- [x] A video speaks with the clone read in its language (Hindi and Hinglish → Hindi, English → English; `cloneFor`), else the other one with a note "create a Hindi voice clone for better narration"; the run keeps `voiceClone: { language, fallback }`.
- [x] The clone screen: ✓ on languages that have a voice, "No Hindi voice yet: your English voice speaks Hindi and Hinglish videos…", a prompt to create the clone the channel's language needs, Remove my Hindi/English voice; reading time and tips per language.
- [x] `audio.voice.cloneLanguages` in `features.yml` lists the languages offered (`[en-IN, hi-IN]`); the clone route refuses others.
- [x] Fish Audio gets the exact paragraph as `texts` (the transcript, S18.7); Sarvam gets the language. `VoiceCloneCreated` carries the language. Later: `VoiceCloneLanguageSelected` waits for the New Relic Browser agent (E30).
- [x] Tests: the migration, `cloneFor`, two clones side by side, replace and remove one language, the fallback note; Playwright: Hindi script and font, the mismatch warning, `lang=en-IN` sent, the per-language state.

### S18.10 Simple Audio settings: only "Your Voice Audio" (issue #104)
Status: done (2026-12-20) · Depends on: S18.9
Answers to the issue's questions: (1) the key box is hidden (the site's key pays); (2) Google / Sarvam / Kokoro are hidden from users only, kept in code and in Admin → Users overrides; (3) the narration language picker stays (English vs Hindi clones); (4) yes: `sections.voicePicker` in `features.yml` (false = the simple page; true = the full settings again).
- [x] Audio settings shows only the "Now:" line and "Your Voice Audio" (record, play sample, record again, remove; narration language): no Voice dropdown, Fish model, key box or provider voices.
- [x] No provider or model names on the page (heading, "Now:", notes, consent, confirm dialogs, clone/remove messages from the API): "your voice", "a free standard voice", "our voice partner".
- [x] Every video speaks with the default voice (Fish Audio + its default model; the free voice until the user records theirs): `fixedVoice()` in `store.cfg()` (`withOverrides`), before the owner's override, which still wins. The saved choice is never changed, so turning the picker on brings it back; old videos keep `run.voiceModel`. Saving a voice provider or model answers 404 while the picker is hidden.
- [x] Tests: `simpleVoiceNow`, `fixedVoice` + override + section mapping; Playwright: the real config shows the simple page with no provider names. The full page's tests (E18) still run with the picker on.
- Rollback: `voicePicker: { visible: true }` in features.yml (or a `features.<env>.yml`), no data to undo.
