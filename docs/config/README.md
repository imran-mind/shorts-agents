# The feature config (`backend/config/features.yml`)

One committed file decides what the site offers: which voice providers and AI models users can pick, which one is
the default, whose keys pay, and which settings sections show. Change the file, commit it, and deploy: no code
changes. (E21, issue #27.)

## How to change it

1. Edit `backend/config/features.yml`. Every entry has a comment saying what it is and what it costs.
2. Locally: restart `npm run dashboard`. The file is read once at start-up.
3. On the server: commit to `main` and let the Deploy workflow run (or run it by hand).

The server **refuses to start** when the file is invalid and prints every problem at once. Check a change locally
first: `npm run cli -- status` loads it like every other command.

The rules it checks:

- Each block (`audio.voice`, `ai.writer`, `ai.video`) has at least one enabled provider, and exactly one provider
  with `default: true`, which must be enabled.
- Each provider lists at least one model, and exactly one model with `default: true`. In an enabled provider that
  default model must be enabled.
- Providers and models are ones the code can call: voice `fish`, `kokoro`, `google`, `sarvam`; writer `claude`
  (`haiku` / `sonnet` / `opus`), `openai`, `gemini`; video `claude`.
- No unknown fields, and nothing that looks like a key or token. Only the **name** of the env var that holds a key
  goes here (`apiKeyEnv`), never its value.

## What each part does

| Part | Meaning |
|---|---|
| `enabled` | Offered and used. A disabled provider or model is never shown and never called. |
| `default` | What new users get, and what a turned-off saved choice moves to. |
| `label`, `tag` | The text users see. A tag (e.g. "Most affordable") shows next to the option. |
| `price` | USD per 1M tokens (`in` / `out`) for the AI writers: used for each run's cost lines. Read from the official pricing pages (2026-12-09). |
| `ai.writer.webSearch` | USD per web search, for the cost lines. |
| `research.web` | S40.2: the web research brief: `maxSearches` (searches one video's research may make, default 6) and `freshDays` (a fact older than this is marked dated, default 365). |
| `ai.writer.fallback` | E23: providers asked, in order, when the chosen AI still fails after two retries (rate limit, outage); skipped when off or without a key. `[]` = none. |
| `audio.voice.cloneProviders` | Where Clone my voice may record to (only the enabled ones count). |
| `audio.voice.cloneLanguages` | Issue #87: the narration languages a voice can be cloned in (`en-IN`, `hi-IN`), in this order; one clone per language. |
| `keys.mode` | `platform`: everyone runs on the site's keys and nobody enters keys. `own`: each user saves their own keys (E16). |
| `sections.<id>.visible` | `false`: not rendered anywhere, removed from Setup, its links go to the plain Profile page, and its API routes answer 404. |

When only one option is enabled, the dashboard shows it as a fixed, read-only field instead of a one-item dropdown.

### Sections

| Section | What it hides |
|---|---|
| `youtubeStatusBadge` | The YouTube card on Profile (connected / Reconnect YouTube / Connect YouTube). |
| `youtubeConnection` | The form for a user's own Google app (client ID, secret, API key). |
| `apiKeys` | Every key box (AI, voice), Show key and Check my keys. |
| `aiWriter` | "Which AI writes your videos". |
| `telegramBot` | Telegram approvals (users then approve in Video drafts). |
| `channelProfile`, `posting` | The two parts of the channel card. |
| `videoSettings` | Language, length, layout, editing style. |
| `audioSettings` | The whole Audio settings card. |
| `cloneVoice` | Clone my voice. |
| `voiceSamples` | The ▶ sample buttons. |
| `voicePicker` | Issue #104: the Voice and Fish Audio model pickers, the voice key box and provider voices in Audio settings. Off (the default): users see only "Your Voice Audio" and every video uses the default voice (admin overrides still apply); their saved choice is kept. |
| `runMode` | Create videos → on demand / scheduled. |
| `ideas` | Create videos → ideas by date. |
| `setupPage` | The first-visit Set up connections page (it then redirects to Profile). |

## What happens to saved choices

Turning an option off never breaks anyone. The first time a user loads the dashboard after the change, and at the
start of every job (scheduled runs too), their saved choice moves to the default. One line goes in the log, e.g.
`llm.openaiModel gpt-5.4-mini is turned off on this site: now gpt-6-luna`. Their clones, voices and profile stay as
they are. Until then the backend runs the default anyway: it never calls a turned-off model.

## Per-environment overrides

Set `FEATURES_ENV` (e.g. `production`) and add `backend/config/features.<FEATURES_ENV>.yml`. It is merged over the
base file, and only the keys it lists change. The result goes through the same checks. Example, a staging site that
shows Telegram and uses each user's own keys:

```yaml
# backend/config/features.staging.yml
keys:
  mode: own
sections:
  telegramBot: { visible: true }
  apiKeys: { visible: true }
```

With no override file, the base file is used as it is.

## Keys: where to get each one

The values go in `backend/.env` locally, and in `deploy/prod.env` for the server (then run `deploy/setup-gcp.sh`
step 3, which stores it as Secret Manager secret `shorts-env`, and redeploy). With `keys.mode: platform`, these keys
pay for **every user's** videos.

| Env var | Needed when | Where |
|---|---|---|
| `ANTHROPIC_API_KEY` | Claude writes, and always for the video build and frame check | console.anthropic.com → API keys |
| `OPENAI_API_KEY` | OpenAI is enabled | platform.openai.com → API keys |
| `GEMINI_API_KEY` | Gemini is enabled | aistudio.google.com → Get API key |
| `FISH_AUDIO_API_KEY` | Fish Audio is enabled | fish.audio → API keys |
| `GOOGLE_TTS_API_KEY` | Google voices are enabled | Google Cloud → Credentials → API key, with the Text-to-Speech API enabled |
| `SARVAM_API_KEY` | Sarvam is enabled | dashboard.sarvam.ai |
| `SHARED_YT_CLIENT_ID`, `SHARED_YT_CLIENT_SECRET`, `SHARED_YT_API_KEY` | Always (users only press Connect YouTube) | Google Cloud → Credentials (`deploy/GOOGLE-APP.md`) |
| `SECRETS_KEY` | Always on the server: seals saved keys and YouTube tokens | `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `FEATURES_ENV` | Optional, not a secret | `production` on the server |

A missing key never fails silently. A missing AI key stops the video before it starts, with a message for the site
owner. A missing voice key falls back to the free Kokoro voice, with a note in the run.

## YouTube: what the site asks for, and why

Connect YouTube asks for these three permissions and no others. All three are needed:

| Scope | Why |
|---|---|
| `youtube.upload` | Upload each approved video (scheduled, private until its time) and set its thumbnail. |
| `youtube.readonly` | One call after Connect YouTube (`channels.list`, `mine=true`): the channel's name, handle, picture, description and subscriber count, shown on Profile. |
| `yt-analytics.readonly` | Read each uploaded video's results 1, 3, 7 and 30 days after upload, for the Analytics page and the next scripts. The Analytics API needs only this one. |

The refresh token Google returns is stored encrypted with `SECRETS_KEY` (AES-256-GCM) in the user's MongoDB
`user_secrets` document (S19.5; a token file from before moves in by itself). Without MongoDB and `SECRETS_KEY`, it is
the data folder's `youtube-token.json`.
Profile shows the real state of the connection. **Connected** means a token refresh just worked with every
permission; it is checked again at most every 15 minutes, and at once after connecting or disconnecting.
**Reconnect YouTube** means Google refused it: it expired, was removed at myaccount.google.com/permissions, or a
permission is missing.

## Costs

The defaults are the cheapest that do the job: Fish Audio S3 Pro (free, fair use) with the user's clone, else the
free Kokoro voice; Claude Haiku 5.5 for the text; Claude Sonnet 5.5 for the video build. You pay for every user's
AI and voice. These caps still apply: `USER_DAILY_VIDEOS` per user, each user's share of the YouTube quota, and
`limits.dailyUsd`. If quality matters more than price, change a default in the file: it's a one-line change.
