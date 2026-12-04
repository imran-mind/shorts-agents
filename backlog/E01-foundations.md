# E1 · Foundations

[← Backlog](../backlog.md)

**Phase:** 1 · **Goal:** CLI, run store, Claude wrapper, resume · **Milestone:** `step hello` round-trips and resumes

### S1.1 Repo scaffold
Status: done (2026-12-03) · Depends on: none
- [x] `package.json` (type module, Node 22 engines), `tsconfig.json` (strict, ESM, NodeNext), scripts: `cli`, `test`, `typecheck`
- [x] Dev deps: `typescript`, `tsx`, `@types/node`; deps: `zod` (v4). Nothing else
- [x] Folders from CLAUDE.md layout created with `.gitkeep` where empty
- [x] `.gitignore` covers `node_modules`, `.env`, `data/`, `archive/**/*.mp4`, `archive/**/*.jpg`, `video/out/`, `video/tts/.venv`
- [x] `.env.example` lists every variable with a comment; `config.json` created from the shape in `tech-stack.md` with bracketed placeholders
- [x] `npm run typecheck` passes on an empty `src/cli.ts`

### S1.2 Store: JSON, collections, run files
Status: done (2026-12-03) · Depends on: S1.1
- [x] `lib/store.ts`: `readJSON`, `writeJSON` (atomic write: temp file + rename), `cfg()` loads and validates `config.json` with Zod
- [x] Collections with typed get/set: hookBank, contentMap, lessons, posted, channelStats, discoveredChannels, replyDrafts, telegramOffset
- [x] Run files `data/runs/<YYYY-MM-DD>[-n].json` using **local** date; `runState(id)` returns an object with `save()`, `mark(step)`, `note(msg)` (timestamped), `addCost(usd, ms, step)`
- [x] `currentRunId()` and `newRunId()` match the reference behaviour (`-2`, `-3` for extra runs the same day)
- [x] Tests: atomic write, run id naming, `mark` is idempotent, notes keep order

### S1.3 Claude wrapper
Status: done (2026-12-03) · Depends on: S1.1
- [x] `lib/llm.ts`: `ask<T>(prompt, zodSchema, opts)` and `work(prompt, { cwd, allowedTools, model, addDirs })` exactly as described in CLAUDE.md
- [x] Prompt sent on stdin; schema from `z.toJSONSchema()`; result re-validated with `schema.parse(structured_output)`
- [x] Errors are actionable: CLI missing, not signed in, `is_error`, invalid JSON, schema mismatch (include first 500 chars)
- [x] Returns cost (`total_cost_usd`) and duration so callers can log them
- [x] Spawn function is injectable so tests use a fake `claude`
- [x] Tests with the fake: success, `is_error`, malformed output, schema mismatch

### S1.4 Prompt loader
Status: done (2026-12-03) · Depends on: S1.1
- [x] `lib/prompts.ts`: `prompt(name, vars)` reads `prompts/<name>.md`, replaces `{{var}}`
- [x] Throws if a placeholder in the file has no value (catches typos); a `vars` key not used in the file is allowed
- [x] Shared partial `prompts/_channel.md` (channel, handle, niche, description, audience) injectable as `{{channel_profile}}`
- [x] Tests: replacement, missing variable error, partial include

### S1.5 CLI and pipeline runner
Status: done (2026-12-03) · Depends on: S1.2
- [x] `src/cli.ts` commands: `status`, `run [--new]`, `plan [--new]`, `step <name>`, `tick`, `approve <eNN>`, `replies`, `analytics`, `seed`, `posted <eNN> <youtubeId>`, `login`, `telegram-id`, `dashboard`, `schedule` (later ones stubbed until their story)
- [x] `src/pipeline.ts`: runs a list of steps; skips `done`; sets `current`; on error sets `failed`, notes the message, sets exit code 1, calls a `notify()` hook (no-op until S5.4)
- [x] A lock file in `data/` prevents two runs at once (stale lock older than 2 h is cleared)
- [x] `status` prints: keys present (yes/no per integration), hook bank size, content map counts (proven/made), lessons, posted count, last run date, done steps, last 8 log lines, total cost
- [x] Tests: resume skips done steps; failure stops and records; lock prevents a second run

### S1.6 Hello step end to end
Status: done (2026-12-03) · Depends on: S1.3, S1.4, S1.5
- [x] `agents/hello.ts` asks Claude for `{ greeting: string, channelIdea: string }` using a prompt with `{{channel_profile}}`
- [x] `npx tsx src/cli.ts step hello` saves the output and cost in today's run file
- [x] Running `run` with `["hello"]` twice does not call Claude the second time
- [x] **Owner check:** run it once with the real CLI
