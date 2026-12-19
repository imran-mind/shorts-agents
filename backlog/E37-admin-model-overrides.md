# E37 · Admin model overrides and cost view (issue #84)

[← Backlog](../backlog.md)

Status: **Phase 1 built 2026-12-19** (S37.1, S37.2, S37.5, S37.7); Phase 2 todo. Branch when built: `feature/admin-user-overrides`.

**Precedence (everywhere):** admin override > the user's own choice > the feature config default.

## 1. Codebase findings

| What | Where |
|---|---|
| Admin Users page | `frontend/src/pages/admin/AdminPage.tsx` (table `#admin-users`, "Default for everyone", "Changes") |
| Admin API | `backend/src/api/server.ts` `/api/admin/*` (owner check → 403), `adminUsers()`, `audit()`; types `AdminUsers` / `AdminUser` / `AdminQuotaBody` in `api/types.ts` |
| Limits + Changes log | per-user `quota.{daily,unlimited,resetAt}` in each user's config; global `quota.{defaultDaily,audit[]}` in the owner's config; `lib/quota.ts` `audited()` keeps the log |
| User's audio / LLM choice | user config: `video.engine`, `video.fishModel`; `llm.provider`, `llm.openaiModel`, `llm.geminiModel`; `models.text` (Claude), `models.research`, `models.video` |
| Feature config / registry | `backend/config/features.yml` → `lib/features.ts` (`pick`, `allowed`, `resolve`, `staleChoices`, `syncSaved`, `priceOf`) |
| Where settings are read | every agent reads `store.cfg()` (`models.text`, `cfg.llm`, `video.engine`…); `store.ts` `cfg()` is the **one choke point** for CLI jobs, the tick and the API |
| In-progress videos | `pipeline.ts` `pinWriter(writerOf(run))`: the writer is pinned on the run; resume/retry reuse it (E33) |
| Per-video costs | `run.costs[] { step, usd, ms, provider?, model?, fallback? }` + `run.costUsd` in each run file (`lib/schemas.ts`); `lib/costs.ts`; draft cards' "Cost by step" |

## 2. Schema changes

- User config: `adminOverrides?: { audio?: { provider, model, setBy, at }, llm?: { provider, model, setBy, at } }`. Kept **separate** from `video.*` / `llm.*`, so clearing restores the user's own choice exactly. Only the owner's admin routes write it.
- Changes log: same `quota.audit` entries (`{ at, by, user, field, from, to }`), new `field` values `audio`, `llm`, `audio cleared`, `llm cleared`. No format change.
- Costs: **aggregate on read** (sum `run.costs` of each user's run files for today / this month / all time). Users × runs is small in the beta; add a per-user monthly cache only if Admin → Users gets slow (> 1 s).

## 3. Resolver

`lib/features.ts` `resolveUserModels(cfg, f)` = today's `resolve()` with the override applied first:
1. override set and still in the config (even if disabled: the admin's per-user allow) → use it, source `admin`;
2. else the user's choice if enabled → source `user`;
3. else the default → source `default`. An override whose provider/model is gone from the config → default + `invalid: true` (shown as "Override no longer valid").

Enforcement at the choke point: `store.cfg()` returns the config with the override written into `video.engine/fishModel` or `llm.provider` + that provider's model field (`models.text` for Claude). So every path (Create, scheduled tick, Recording Studio, edits) follows it with no change to the agents. `syncSaved`/`staleChoices` skip fields under an override, so a disabled-but-allowed model is not "fixed" away. New runs pin the writer (existing `pinWriter`); in-progress and resumed runs keep their pinned writer and their voice parts (E33). User-facing saves (`POST /api/settings`…) keep rejecting disabled models.

## 4. API (all owner-only, 403 otherwise)

- `GET /api/admin/users` (extended): per user `audio` + `llm` `{ provider, model, source, invalid? }`, `cost { today, month, all, perVideo, byStep[], byModel[] }`; plus `totals { today, month }` and `options` (every provider/model of voice + writer with `enabled`, `label`, `price`).
- `POST /api/admin/overrides { userId, audio?: {provider, model} | null, llm?: {provider, model} | null }`: `null` clears. Validates ids against features.yml (unknown → 400), audits each field, `trackEvent("AdminModelOverrideSet" | "AdminModelOverrideCleared", { targetUserId, field, from, to })`, drops the user's cached env.
- `GET /api/state` (user): `locked: { audio?: true, llm?: true }` for Story 6.

## 5. UI

- Admin table row: User · Today · Limit · Audio · LLM · Cost today · **Manage**. Search by email, sort by cost / usage. Totals row.
- Manage: side drawer on desktop, full-screen sheet on phones (< 768 px, E27 rules): daily limit, unlimited, reset, audio override (provider → model, "(disabled globally)" tag, price hint, source label, Clear override), LLM override (same), cost breakdown by step and model. One **Save** sends the changed fields; toast.
- User settings (Audio settings, Write with on Create): an overridden field shows the value, locked, "Set by your admin".

## 6. Stories (phases)

### S37.1 Audio override per user (admin API + resolver)
Status: done (2026-12-19) · Phase 1

### S37.2 LLM override per user (one writer model; research stays on Claude's research model)
Status: done (2026-12-19) · Phase 1

### S37.5 Enforcement in `store.cfg()` + `syncSaved`, new videos only, invalid → default
Status: done (2026-12-19) · Phase 1

### S37.7 Changes log, 403 tests, id validation, New Relic events
Status: done (2026-12-19) · Phase 1

### S37.3 Cost column (today / month / all / per video, breakdown, totals)
Status: todo · Phase 2

### S37.4 Compact table + Manage drawer/sheet, search, sort
Status: todo · Phase 2

### S37.6 Locked fields in the user's settings
Status: todo · Phase 2

## 7. Test plan

- Unit: `resolveUserModels` precedence, invalid override, disabled-but-allowed; `staleChoices` ignores overridden fields; cost aggregation equals the sum of the run files' `costUsd`.
- API: non-owner gets 403 on `GET /api/admin/users` and `POST /api/admin/overrides`; unknown id → 400; set + clear write the audit lines.
- Flow: override a user's LLM to `openai:gpt-6-luna` → their next run's `run.costs` show OpenAI; a run already in progress keeps its pinned writer; clear → their own choice is back. Assign a disabled model to one user → only that user's runs use it; another user's save of it is rejected.
- e2e: Manage drawer saves all fields with one Save; mobile sheet has no sideways scroll at 360 px.

## As built (Phase 1)

- `lib/overrides.ts`: `withOverrides` (applied by `store.cfg()`; `store.rawCfg()` is the user's own), `resolveUserModels`, `allowListOf`, `overrideOptions`, `voiceOf`.
- `features.ts` `setAdminAllow`: a job (`cli.ts`) allows its user's overridden models even when off for everyone; the API process never does, so a user can't save a turned-off model. `syncSaved` reads `rawCfg()`.
- New runs keep `run.voiceModel` and (with an LLM override) `run.writer`; the override beats Create's "Write with". Video and edit steps speak with `voiceOf(cfg.video, run)`.
- `POST /api/admin/overrides`, `GET /api/admin/users` (+ `audio`, `llm`, `options`); Admin → Users has Audio model / LLM model pickers with Set override / Clear override (the Manage drawer is S37.4).
