# E16 · Each user brings their own keys and picks their AI

[← Backlog](../backlog.md)

**Phase:** 13 · **Goal:** every signed-in user controls their own keys and AI spend: their YouTube app, their Claude and/or OpenAI key, which AI writes (and its model), all editable in Profile → Connections · **Milestone:** a second user adds their own keys, picks OpenAI, and their videos are written on their key; the owner's keys never serve them

Owner decisions (2026-12-06):
- **OpenAI scope:** OpenAI can do the text steps:
  - research, genre, hooks, strategy, script, fact check (with web search), cover text, replies, feedback, and hello.
  - Video edits and the frame check stay on Claude (Claude Code agents). Without a Claude key, the frame check is skipped.
- **Own keys only.** A user other than the owner runs only on their own keys. The owner's `.env` keys (YouTube app, Claude, OpenAI, Telegram) and the machine's Claude login serve only the owner.
- **One provider and one model per user,** for every text step.
- **Approved:** the OpenAI Responses API, called with plain `fetch`, with no SDK.

### S16.1 A user's own keys in Profile → Connections
Status: done (2026-12-06) · Depends on: S14.9
- [x] `POST /api/connections/keys {values: {NAME: value | null}}` replaces the Telegram and Google routes:
  - each value is checked before saving (YouTube, `sk-ant-…` for Claude, `sk-…` for OpenAI, Telegram);
  - the client ID and secret go together;
  - a new or removed OAuth client disconnects YouTube;
  - not for the owner.
- [x] Keys are saved encrypted in the user's MongoDB `user_secrets` (`SECRETS_KEY`) and shown only masked.
- [x] `envFor` takes the owner's `YT_*`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, Telegram and Claude login tokens out of every other user's env, and sets `SHORTS_OWN_KEYS=1`.
- [x] Connect YouTube without the user's own app says "Add your YouTube app keys … in Profile → Connections first".
- [x] Profile → Connections (users): YouTube (keys, redirect URI with Copy, how-to, Connect YouTube), AI and Telegram groups, each with masked saved values, Save and Remove. Setup shows the same forms, in 3 steps.

### S16.2 OpenAI for the text steps
Status: done (2026-12-06) · Depends on: S16.1
- [x] `lib/openai.ts`: one Responses API call that sends:
  - `text.format: json_schema`, the step's schema;
  - `tools: [{type: "web_search"}]` when the step lists WebSearch;
  - `store: false`.
- [x] The answer is re-checked with Zod, with one retry. A 401 or 429 says what to fix.
- [x] `ask()` branches on the user's `llm.provider`, and `work()` stays on Claude.
- [x] Without the chosen provider's key, `ask()` stops before calling anything, with "Add your … API key in Profile → Connections". `work()` and the frame check say that edits need a Claude key.

### S16.3 Provider and model choice; spend by AI
Status: done (2026-12-06) · Depends on: S16.2
- [x] `llm: {provider, openaiModel}` is in the config (MongoDB profile per user). The Claude model is `models.text` and `models.research`. `POST /api/settings` takes `provider`, `claudeModel` and `openaiModel`.
- [x] `/api/state.ai`: provider, models, `missing` (which key is still needed), and `spend` this month by AI.
- [x] Run cost entries carry `provider` (old ones count as Claude). The OpenAI cost is tokens × a price table plus web searches.
- [x] Generate, plan, run and replies answer 400 with the missing key's name.
- [x] The owner's Connections has the same AI choice and shows `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` from `.env`, read-only.

### S16.4 Tests and docs
Status: done (2026-12-06) · Depends on: S16.3
- [x] Unit tests (`test/openai.test.ts`):
  - key formats, `needKey`
  - the OpenAI request shape and web search
  - the retry, the 401 message, cost
  - no key means no call
  - settings, spend by AI
- [x] API tests (`test/users.test.ts`):
  - the keys route: the client ID and secret pair, a new client disconnects YouTube, masking
  - own keys only
  - picking OpenAI, and a missing key blocks Generate
- [x] Playwright: a user saves YouTube keys, picks OpenAI and a model, saves an OpenAI key (a Claude key is refused), and removes keys. The owner's page shows the AI keys read-only.
- [x] `tech-stack.md`, `architecture.md`, `backend/CLAUDE.md`, `frontend/CLAUDE.md`, `.env.example` and `deploy/prod.env.example` are updated.

### S16.5 The owner's keys in MongoDB too: one rule for everyone
Status: done (2026-12-06) · Depends on: S16.4

Owner decisions:
- The owner's `.env` keys are copied into MongoDB once.
- The owner also needs a Claude or OpenAI key; this machine's Claude login is never used with login on.

- [x] With login on, `envFor` is the same for the owner:
  - only saved keys;
  - no `.env` personal keys, and no Claude login tokens;
  - `SHORTS_OWN_KEYS=1`.
- [x] `importOwnerKeys()` at start-up (the dashboard and every CLI command):
  - copies the owner's valid `.env` keys, sealed, once (recorded as `importedFromEnv`; only in the owner's own process, never in a job);
  - a key removed later is never brought back;
  - bad values are skipped with a line.
- [x] A CLI command run by the owner uses their saved keys. A user's job no longer gets keys it lacks filled in from `.env` by `process.loadEnvFile` (this was a leak).
- [x] `/api/connections/keys`, `/api/state` keys and Show work the same for the owner. Profile → Connections and Setup show the same editable forms for everyone (`keysInDb`). The read-only `.env` view is only for login off.
- [x] Tests:
  - the import (once, sealed, not re-added, skips bad values, never to other users);
  - the owner needs their own AI key;
  - the owner saves keys;
  - Playwright: the owner's imported keys show masked, and the owner saves and removes a key.
- [x] **`user_secrets` holds one document per user:**
  - shape `{ userId, keys: { NAME: sealed }, importedFromEnv?, updatedAt }`, unique on `userId`;
  - each key is set or removed with its own `$set`/`$unset`, so saves at the same moment keep each other's keys;
  - on start-up the old one-document-per-key rows are moved in, and the old index is dropped.
- [x] **The AI group is one form** (owner, 2026-12-06): the AI in a dropdown (`#ai-provider`), its model, and only that AI's key box: a saved key shows masked (Show / Hide on this computer, Change to type a new one), none saved = an empty box; one Save stores the key and the choice, Remove key takes it away.
- [x] **The Google voice is a user key too** (owner, 2026-12-06): `GOOGLE_TTS_API_KEY` in Profile → Connections → Voice (and Setup step 4, optional), checked as an `AIza…` key, saved encrypted; without it the job uses the free Kokoro voice with a note. The owner's `.env` key is copied in once: the copy records the names it covered (`importedNames`), so a name added later is copied once too.

### S16.6 Run locally, Claude uses this computer's login
Status: done (2026-12-09) · Depends on: S16.5
- [x] Owner (2026-12-09): `npm run dashboard` on their own computer makes videos on that computer's Claude login, never an API key; the deployed site keeps using each user's own key (Claude or OpenAI).
- [x] `scripts/dashboard.mjs` sets `SHORTS_LOCAL=1`; `claudeLoginHere()` is false whenever `NODE_ENV=production` (the Docker image), so the hosted site can never use it.
- [x] Locally: `envFor` keeps the login, `claudeEnv()` leaves `ANTHROPIC_API_KEY` out, `needKey` asks for no Claude key; OpenAI still needs its key. The start-up line and Profile → Connections → AI say so.
- [x] Tests for local and for the deployed image with the marker set by mistake.
