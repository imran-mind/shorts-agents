# E21 · Feature flags and settings config (issue #27)

[← Backlog](../backlog.md)

**Phase:** 18 · **Goal:** one committed file (`backend/config/features.yml`) decides which voice providers, AI models and settings sections the site offers, with the cheapest ones as defaults and the site's own keys paying, so a user only presses Connect YouTube · **Milestone:** on lets-gosocial.com a new user sees Connect YouTube and the AI choice only, and a video made end to end runs on Haiku, Sonnet and the Fish clone (or Kokoro)

Owner decisions (2026-12-09):
- **YAML** read with the `yaml` npm package (recorded in tech-stack.md).
- **Fish with no clone yet → the free Kokoro voice** (today's rule); no library voice.
- **`ai.video`** (Claude only) is in the file with **Sonnet as the default**; Video settings offers the enabled ones.
- **Gemini** is a third writer, default **gemini-3.5-flash-lite**.

Owner-only, outside the code:
- Put `GEMINI_API_KEY`, `FISH_AUDIO_API_KEY` and `FEATURES_ENV=production` in `deploy/prod.env`, then run `setup-gcp.sh` step 3 and redeploy.
- After the deploy: a new user on lets-gosocial.com sees only Connect YouTube and the AI choice, and one video made end to end shows Haiku, Sonnet and Fish (or Kokoro) in its cost lines.
- You now pay for every user's AI and voice: the caps stay (`USER_DAILY_VIDEOS`, the per-user YouTube share, `limits.dailyUsd`).

### S21.1 The config file, its loader and the start-up refusal
Status: done (2026-12-09) · Depends on: S19.4
- [x] `backend/config/features.yml`: `audio.voice` (providers, models, `cloneProviders`), `ai.writer` (Claude, OpenAI, Gemini with prices and `webSearch`), `ai.video` (Claude), `keys.mode`, 16 `sections`; each entry commented; secret values never, only `apiKeyEnv` names.
- [x] `lib/features.ts` loads it (+ `features.<FEATURES_ENV>.yml` deep-merged), checks it with a strict Zod schema and cross-checks (known ids, one enabled default per list, at least one enabled provider, no key-looking values) and throws one clear message.
- [x] `cli.ts` loads it before every command: a bad file stops the dashboard and every job.

### S21.2 Audio settings from the config
Status: done (2026-12-09) · Depends on: S21.1
- [x] Audio settings shows only the enabled voices and Fish models; one option is a fixed field with its tag ("Most affordable"); a turned-off saved voice shows (and runs) as the default.
- [x] `voiceArgs` speaks only with an enabled engine and model (a turned-off one → the default, with a note); samples and cloning refuse turned-off providers; Clone my voice only where `cloneProviders` allows.

### S21.3 The AI writer, Gemini and the video model from the config
Status: done (2026-12-09) · Depends on: S21.1
- [x] `lib/gemini.ts`: `generateContent` with `fetch` (JSON schema output, Google Search grounding, `x-goog-api-key`), cost from the token counts and the file's prices; `ask()` routes Claude, OpenAI or Gemini through `pick()`, so a turned-off model is never called; `work()` uses an enabled video model.
- [x] OpenAI's model list and prices moved into the file (`OPENAI_MODELS` / `OPENAI_PRICES` removed); spend by AI includes Gemini; Check my keys checks a Gemini key.
- [x] "Which AI writes your videos" offers the enabled providers and models with their tags; Video settings has the video model (fixed when only one).

### S21.4 Saved choices follow the config
Status: done (2026-12-09) · Depends on: S21.1
- [x] `resolve()` gives the effective choices; `syncSaved()` moves a saved choice that was turned off to the default once (first `/api/state` per user, and at the start of every job, so scheduled runs too) and logs a line.
- [x] `/api/settings` refuses a turned-off provider or model (400, "… is turned off on this site"); the stored enums stay wide, so no saved value breaks a load.
- [x] New users start on the file's defaults; `config.json` defaults to Fish S3 Pro (free), Haiku for text and research, Sonnet for the video.

### S21.5 The site's keys, the YouTube badge and the sealed token
Status: done (2026-12-09) · Depends on: S21.4
- [x] `keys.mode: platform`: every job gets the site's provider keys from `.env` (and E19's shared YouTube app); a user's saved keys aren't used, nor Telegram keys while Telegram is hidden. `mode: own` keeps E16.
- [x] `/api/state` has `youtube.status` (connected / reconnect / none) from a real token refresh, kept 15 minutes and checked again at once after connect, disconnect or a new Google app. Profile shows the badge, with Reconnect YouTube when Google refused the connection.
- [x] The refresh token is sealed at rest with `SECRETS_KEY` (`{ sealed }`); a plain file is sealed the first time it's read; without `SECRETS_KEY` it stays plain.

### S21.6 Section flags
Status: done (2026-12-09) · Depends on: S21.7
- [x] A hidden section is not rendered anywhere (Profile, Setup steps, Connections rows, Create, Comments); `/dashboard/setup` with the setup page hidden and `/dashboard/profile?sec=<hidden>` go to the plain Profile.
- [x] Its API routes answer 404 (keys, Show key, Check my keys, Telegram, clone, samples, run mode, ideas, the profile parts, settings fields).

### S21.7 The public config and the frontend provider
Status: done (2026-12-09) · Depends on: S21.1
- [x] `GET /api/config/public` (behind the session like every route): the shown sections and the enabled providers and models with labels, tags and defaults, built field by field: never key names, prices, turned-off entries or the keys mode.
- [x] `FeaturesProvider` loads it once after sign-in; no page renders until it arrives, so a hidden section never flashes. `lib/features.ts` (+ tests) holds the choosers.

### S21.8 Docs and tests
Status: done (2026-12-09) · Depends on: S21.1–S21.7
- [x] `docs/config/README.md`: the file, the flags, overrides, the env vars and where to get each key, the YouTube permissions and why each is needed.
- [x] Unit tests: loading and refusals, overrides, `resolve` / `syncSaved`, the public view, 404s and 400s, platform keys, the voice, Gemini (request, cost, retry, a turned-off model), the sealed token and the YouTube status. The unit tests run with everything open (`test/setup.ts`).
- [x] e2e (`features.spec.ts`, the fixture switched to the real file): audio, AI writer, video model, no keys or Telegram, redirects, the badge states, phone width.
- [x] tech-stack.md (`yaml`, Gemini, the file), architecture.md, both package CLAUDE.md files, `.env.example`, `prod.env.example`, current phase.
