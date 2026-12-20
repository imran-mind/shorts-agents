# E40 · Web research stories, creator taste, unique videos (issue #93)

[← Backlog](../backlog.md)

Status: **in progress** (plan approved by the owner starting S40.1, 2026-12-20). Branch when built: `feature/web-research-stories`.

## 1. Codebase findings

- **Pipeline today** (`cli.ts` `PLAN`, after #92): `research → hooks → strategy → script → factcheck → safety → style`, then `video → framecheck → cover → approval → publish`.
- **`agents/research.ts`** (425 lines) is all YouTube: `measureMyChannel` (my last `research.lastN` Shorts, my median), `ensureGenre` (`agents/genre.ts`: genre from my profile + my own titles, cached weekly in `data/genre.json`), `buildQueries` (topic + genre searches + `research.searches`), `search.list` (100 quota units each, up to 8), channel discovery with a genre fit check (`prompts/channelfit.md`, `discovered-channels.json`), `findOutliers` / `rankWithTopic` (≥ 3× a channel's median, max 15), an off-topic check (`prompts/offtopic.md`). Writes `run.outliers`, `run.offTopic`, `run.genre`, `channel-stats.json`.
- **`agents/hooks.ts`** turns each new outlier's opening into generic hook templates (`prompts/hooks.md` `{{outliers}}`) into `hook-bank.json`; nothing new without outliers.
- **`agents/strategy.ts`** picks the topic with `{{outliers}}` (`prompts/strategy.md` lines 35–36), the hook bank, the content map, lessons, and the requested topic; writes `run.topic` (+ takeaway).
- **`agents/script.ts`** writes from `run.topic`, template rules, lessons, angle; no research facts reach it today, so the script relies on the model's own knowledge.
- **`agents/factcheck.ts`** already uses the web: `ask(..., { tools: ["WebSearch", "WebFetch"], model: cfg.models.text })`. In `lib/llm.ts` Claude gets the CLI tools; OpenAI (`lib/openai.ts`) maps that to the Responses API `web_search` tool; Gemini (`lib/gemini.ts`) to `google_search` grounding. Search cost is added per call from `ai.writer.webSearch` in `config/features.yml` (Claude 0.01, OpenAI 0.01, Gemini 0.014 per search / grounded prompt).
- **Similarity:** `lib/safety.ts` `scriptSimilarity` (word shingles, Jaccard × 3, 0–100), `SIMILAR_AT = 60` (rewrite once), `VERY_SIMILAR_AT = 80`; only the creator's own last 20 videos.
- **Taste data we have:** `channel-stats.json` (my Shorts' titles, views, median), genre, lessons (`lessons.json`, from day-3 hits/flops), content map, profile (category, template, language, angle). With MongoDB, videos live in the `videos` collection per user (`lib/videos.ts`).
- **Workflow view:** `frontend/src/lib/graph.ts` nodes `research`, `hooks`, `strategy`, ...; draft cards show cost by step.

## 2. Web research design

- **Tool:** the provider's own web search through `ask(..., { tools: ["WebSearch", "WebFetch"] })`, the same path as the fact check, so Claude, OpenAI and Gemini all work and keys stay server-side. No new search API or library.
- **Model:** the cheap text model (`models.text`, admin overrides apply) for search + summarizing; the writer model only for the script.
- **Budget:** 1 research call, at most 6 searches (`research.web.maxSearches`, features.yml), sources ranked in code: official / government / standards bodies / docs > research papers > reputable news > encyclopaedias > blogs; social posts and video sites dropped. Each fact keeps its URL, publisher and date; facts older than `research.web.freshDays` (default 365) are marked dated.
- **Cost estimate per video:** 6 searches ≈ $0.06 (Claude/OpenAI) or 1 grounded prompt ≈ $0.014 (Gemini) + about 15–25k input tokens on the cheap model ≈ $0.02–0.04. **Total ≈ $0.04–0.10**, versus today's YouTube research (quota, plus 2–3 small LLM calls). Prices to be re-checked in official docs at build time (see the note at the end).
- **Research brief schema** (`researchBriefSchema` in `lib/schemas.ts`):
  ```ts
  { topic: string, summary: string,
    facts: { id: string, text: string, sourceIds: string[], date?: string, kind: "fact"|"number"|"news"|"expert"|"example" }[],  // 6–15
    sources: { id: string, url: string, title: string, publisher: string, date?: string, tier: 1|2|3|4 }[],
    timeline?: { when: string, what: string }[],
    angles: { id: string, title: string, hook: string, why: string }[],  // 3–5
    myths: { myth: string, truth: string, sourceIds: string[] }[],
    openQuestions: string[], confidence: "high"|"medium"|"low", fresh: boolean }
  ```
  Code drops facts without a source, sources without https, and ranks sources; `confidence: "low"` (fewer than 3 sourced facts) shows a note and the script stays general, never invented.
- **Let AI pick:** a `trend` mode of the same step: 1–2 searches for fresh news in the user's genre (`genre.topics`), the AI picks one topic, then the normal brief.

## 3. Channel taste profile

- **Read:** the user's own last 30 Shorts (titles, durations, views vs. their median, publish times) from `channel-stats.json`, their own past scripts (`runs`, last 20: tone, line length, language mix, humour), lessons, profile (category, template, language). Never other channels.
- **Schema** `tasteSchema`: `{ tone, vocabulary: "simple"|"technical"|..., humour: 0–3, languageMix, avgSeconds, structure, examplesTheyUse: string[], doMore: string[], avoid: string[], basedOn: { videos, at } }`.
- **Built** by one cheap LLM call over that data, checked in code; stored like the genre: `data/taste.json` (MongoDB profile with users), rebuilt weekly or when the profile changes (reuse `genre.ts`'s hash + age rule; the genre step folds into it).
- **No channel / no videos:** built from the profile only (category, template, language, angle), marked `basedOn.videos = 0`.
- Feeds `{{taste}}` into hooks/angle, strategy and script prompts; "Your angle" stays first and wins on conflict.

## 4. Variation design (same topic, different users)

- **Angle pick per user:** the brief gives 3–5 angles; the strategy step scores them in code with the taste profile, the user's own angle, and their past topics (content map), plus a per-user seed (hash of user id + topic) to break ties, so two users rarely start from the same angle.
- **Cross-user check, safely:** a server-side index of **fingerprints only**: for each finished script, store `{ topicKey, shingleHashes (MinHash, 64 numbers), at }` in a MongoDB collection `script_fingerprints` (no text, no user id shown; the user's id kept only to skip their own). The new script's MinHash is compared to the same-topic fingerprints of the last 30 days; the score is 0–100 like `scriptSimilarity`. No user's text is ever read into another user's prompt or shown.
- **Threshold:** `variation.rewriteAt: 55` in `config/features.yml`; at or above it the script step rewrites once with "take a different angle / examples / structure" (like the safety rewrite). Score saved on the run (`run.variation = { score, rewritten }`), shown to nobody else.
- **Visual / music / editing:** the editing engine's rhythm (`video/src/pacing.ts`) and music pick already vary per video; add the per-user seed to the punch-in rhythm and the style pick.

## 5. Pipeline changes

| Step | Change | Input → output | Checkpoint |
|---|---|---|---|
| `research` | **replaced**: web research (no YouTube search, no outliers) | topic / trend → `run.research` (brief) | files: none; keys `research` |
| `taste` | **new** (cached weekly, usually instant) | profile, own Shorts, own scripts → `run.taste` | keys `taste` |
| `hooks` | **changed**: 3 hooks for this video from the brief's angles + taste (+ hook bank as generic patterns only) | brief, taste → `run.hooks` | as today |
| `strategy` | **changed**: picks angle + hook + takeaway from the brief (no outliers) | brief, taste, angle, lessons → `run.topic` | as today |
| `script` | **changed**: story from the brief; each line cites fact ids | brief, topic, taste, template → `run.script` (+ `factIds` per line) | as today |
| `variation` | **new**, after `safety` (or inside it) | script → `run.variation`, maybe rewrite | keys `variation` |
| `factcheck` | **changed**: checks lines against the brief's facts and sources first, searches only lines without a matching fact | script, brief → as today | as today |

- `channelStats` (my median) stays: analytics and hit/flop need it, moved to the tick job.
- **Older runs:** `run.outliers` stays readable; the view shows the old "Research (outliers)" panel when a run has `outliers` and no `research` brief; resume of an old run that already finished research skips it as today.

## 6. Prompt changes

- `prompts/research.md` (**new**): search plan, source tiers, output the brief, never invent, mark low confidence.
- `prompts/taste.md` (**new**): describe the creator's style from their own titles/scripts only.
- `prompts/hooks.md`: from the brief's angles + taste, not outliers; `{{outliers}}` removed.
- `prompts/strategy.md`: `{{research}}` + `{{taste}}` replace `{{outliers}}`.
- `prompts/script.md`: story shape (hook → tension → reveal → takeaway), 1–2 concrete examples from the brief, every claim tied to a fact id, `{{taste}}`.
- `prompts/factcheck.md`: the brief's facts and sources are given; search only what they don't cover.
- `prompts/offtopic.md`, `channelfit.md`: no longer used by research (kept for older code paths until removed).

## 7. UI changes

- Workflow graph: `research` → "Web research", new `taste` ("Your style", shows "cached" when not rebuilt) and `variation` nodes; StepPanel for research shows the brief (facts with source links via `safeUrl()`, angles, confidence).
- Draft card: a "Sources" list (publisher + link) under the script; cost by step shows "Web research".
- Settings: none needed (the threshold and search budget are in features.yml).

## 8. Stories and phases

### S40.1 Stop researching other YouTube Shorts
Status: done (2026-12-20) · Phase 1
- [x] Research no longer searches channels or outliers; no `search.list` / discovery calls; outliers out of the hooks and strategy prompts.
- [x] Older runs with outliers open, resume and show as before; the graph shows the new names.
- [x] Built: `research` measures only my own channel (`measureMyChannel`) and the genre (also without a YouTube key, from the profile), saves `run.genre`; `hooks` adds nothing to the bank (no AI call) until S40.2; `prompts/hooks.md`, `channelfit.md`, `offtopic.md` and their schemas removed; `research.searches`, `research.channels`, `maxDiscover`, `outlierMultiple` and `discovered-channels.json` stay in the config/store, unused (the owner's open question on `research.channels`). Dashboard: "Web research" / Hooks text, the research panel shows the genre, or an older run's outliers.

### S40.2 Deep web research brief
Status: done (2026-12-20) · Phase 1 · Depends on: S40.1
- [x] One web research call (≤ 6 searches) with the brief schema above, a URL for every fact, ranked sources, freshness, low confidence stated.
- [x] Let AI pick uses the trend mode; the fact check checks against the brief.
- [x] Built: `research` makes one `ask()` with WebSearch/WebFetch on `models.text` (`prompts/research.md`, `researchBriefSchema`); the cap is `research.web.maxSearches` (features.yml, default 6; told in the prompt: the Claude CLI has no per-call search cap) and `freshDays` (365). `lib/brief.ts` cleans it in code: https only, social / video sites dropped, tiers fixed for known sites (gov / standards / `docs.` = 1, papers / `.edu` = 2, news / encyclopaedias = 3, blogs = 4; other sites keep the AI's), ranked by tier then date, facts and myths without a kept source dropped, dated facts marked, < 3 facts = low confidence; saved as `run.research` (`mode`, `fresh`, `dropped`). With no topic asked for, the same call runs in trend mode (fresh news in the genre's topics, never "Already made"), and strategy keeps that topic; strategy and the fact check get the brief (`briefText`); hooks are the brief's angles (no AI call, never in the bank). A failed call is a note and the run goes on without a brief. Dashboard: the Web research panel shows the brief (facts with source links via `safeUrl`, angles, myths, ranked sources, confidence). Left for later: the script citing fact ids (S40.3), the draft card's Sources list and the cost / event lines (S40.6). `research.channels` stays (style references for S40.4, PR #97).

### S40.3 A compelling story from the brief
Status: todo · Phase 1 · Depends on: S40.2
- [ ] The script follows hook → tension → reveal → takeaway, uses 1–2 concrete examples from the brief, and every line maps to fact ids (checked in code); English, Hindi, Hinglish keep working.

### S40.4 Channel taste profile
Status: todo · Phase 2 · Depends on: S40.1
- [ ] Built from the user's own channel / scripts (else the profile), stored per user, rebuilt weekly or on profile change; feeds hooks, strategy and script; the angle wins.

### S40.5 Same topic, different videos
Status: todo · Phase 2 · Depends on: S40.3, S40.4
- [ ] Per-user angle pick; MinHash fingerprints across users (no text shared); one rewrite at ≥ `variation.rewriteAt`; score on the run; per-user seed for rhythm and style.

### S40.6 Cost, checkpoints and events
Status: todo · Phase 3 · Depends on: S40.2
- [ ] "Web research" cost line; cheap model for search; checkpoints for new steps; `ResearchCompleted` (sources, cost, ms) and `VariationChecked` (score, rewritten) events.

## 9. Test plan

- Unit: brief clean-up and source ranking, fact-id mapping, taste cache rule, MinHash similarity, angle scoring, old-run compatibility (fixture run with outliers).
- Real runs (owner): 3 topics × 3 test users with different channels (one with no videos), English and Hinglish. Check per video: every fact has a working source, the fact check finds no major issue, a story read-through score (1–5) by the owner, cross-user similarity of the 3 videos per topic (target < 40), cost (target ≤ $0.10 research) and research time (target ≤ 60 s).

## 10. Notes

- No new tool or library: the providers' web search, MongoDB (one new collection), node:crypto for hashes.
- Removes ~800–1,000 YouTube quota units per video (search.list and channel lookups).
- **Prices checked 2026-12-19:** Claude web search: $10 / 1,000 searches plus tokens for the results; failed searches free; `max_uses` caps searches per call (platform.claude.com web search tool docs). OpenAI and Gemini pricing pages could not be reached from this session (hosts not allowed): the features.yml values ($10 / 1,000 calls; Gemini $14 / 1,000 grounded prompts after the free allowance) must be re-checked before Phase 1 ships.
- **Open questions for the owner:** ~~keep `research.channels` as "style references", or drop it?~~ **Keep (owner, 2026-12-20):** `research.channels` stays as optional style references: their titles/openings may guide tone and structure in S40.4 (taste), never their wording or facts. MinHash index in MongoDB only (no fingerprints without MongoDB), OK?
