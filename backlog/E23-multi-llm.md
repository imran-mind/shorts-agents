# E23 · Multi-LLM: pick the AI per video, retries and fallback (issue #20)

[← Backlog](../backlog.md)

**Phase:** 20 · **Goal:** creators choose which AI writes each video, generation keeps working when one provider fails, and every cost line says which model it paid for · **Milestone:** a video written with Gemini whose fact check fell back to Claude shows both on its draft card

How it fits (findings, 2026-12-10):
- Every text step already goes through one function, `ask()` in `backend/src/lib/llm.ts` (E16, E21): Claude through the Claude CLI, OpenAI's Responses API and Gemini's generateContent with plain `fetch` (no SDK), each with the step's JSON schema, web search, token cost and one repair retry on a bad answer. Video building, the frame check and edits stay on Claude (`work()`: they need the CLI's file tools).
- The model registry is `backend/config/features.yml` (E21): provider, model id, label, tag, price per 1M tokens, enabled, default, prices read from the official pages. Profile → AI settings picks the provider and model; a turned-off model falls back to the default by itself (`pick()`, `syncSaved`). Keys: the site's (`keys.mode: platform`, Secret Manager) or each user's own, sealed in MongoDB (BYOK, E16). Prompts are `backend/prompts/*.md`, one per step, shared by every provider.
- **Abstraction:** adapters built directly (≈ 100 lines each, `fetch`), no Vercel AI SDK / LiteLLM / OpenRouter: the stack rule is no new libraries without the owner, and OpenRouter adds a markup and a middleman for the keys. A new provider = one adapter like `lib/gemini.ts` + its block in features.yml.

### S23.1 One layer for every provider
Status: done (2026-12-10) · Depends on: S21.3
- [x] `ask()` is the one entry for every text step on Claude, OpenAI and Gemini; JSON schema output re-checked with Zod, one repair retry on a bad answer.
- [x] The result carries the cost, the time, the provider and (E23) the model that answered (`Usage.model`); `work()` says its model too.

### S23.2 The model registry
Status: done (2026-12-10) · Depends on: S21.1
- [x] `config/features.yml` lists each writer model with label, tag, price, enabled and default; disabled ones are never called and saved choices move to the default.

### S23.3 "Write with" on Create
Status: done (2026-12-10) · Depends on: S23.2
- [x] Create → Make a video now has a "Write with" dropdown (`#gen-writer`): "My AI settings" or any enabled writer model ("Gemini · Gemini 3.5 Flash-Lite").
- [x] `POST /api/generate` takes `writer: { provider, model }` (400 when the config doesn't offer it, or the key is missing) → `run --new --writer provider:model`.
- [x] The run keeps it (`run.writer`); `pipeline.ts` pins it around every step (`pinWriter`), so its research, script, fact check, cover and later edits use it.

### S23.4 Retries and the fallback chain
Status: done (2026-12-10) · Depends on: S23.1
- [x] A transient failure (429, 408, 5xx, overloaded, network drop) is tried again after 2 s, then 6 s; a bad key or a bad answer is not retried (`isTransient`).
- [x] When the chosen AI still fails, `ai.writer.fallback` in features.yml (`[claude, gemini, openai]`) names who's asked next, in order, skipping the same provider, turned-off ones and ones without a key; Live logs say who took over.
- [x] When every AI fails, the step fails with the last error (the run stops and notifies, as before); the cost of every try is counted.

### S23.5 Each cost with its model
Status: done (2026-12-10) · Depends on: S23.1
- [x] Each run cost line records the model and whether it was a fallback (`costs[].model`, `costs[].fallback`).
- [x] Video drafts → each card's "Cost by step" lists every step's cost and model ("Script · $0.004 · GPT-6 Luna"), marks fallbacks, and says which AI the video was written with.

### S23.6 Stream the script as it's written
Status: todo · Depends on: S23.1
- [ ] The script and story steps stream their text to Live logs / the run page as it's written, on every provider, with "Writing with Gemini…"; Stop and Regenerate with another model.

### S23.7 Compare models
Status: todo · Depends on: S23.3
- [ ] Generate the same script with 2–3 models side by side with the cost of each, and continue with the one picked; the admin runs it on a fixed set of Hindi and English prompts.

### S23.8 Usage log and admin cost table
Status: todo · Depends on: S23.5
- [ ] Every call logged per user, provider and model in MongoDB (no prompt or output text); an admin page with a simple table of spend by provider, model and user; per-user and per-provider rate limits.
- Open question for the owner: which models each subscription plan may use (issue #20 Story 3's TODO).
