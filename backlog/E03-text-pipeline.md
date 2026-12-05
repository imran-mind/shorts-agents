# E3 · Text pipeline

[← Backlog](../backlog.md)

**Phase:** 2 · **Goal:** Hooks → strategy → script → fact check · **Milestone:** **M1:** `plan` gives a script worth posting

### S3.1 Hooks agent
Status: done (2026-12-03) · Depends on: S2.4
- [x] `prompts/hooks.md` + schema `{ hooks:[{ hook, type, sourceTitle, topic }] }`; types: Story, Myth, Question, Shock-number, Personal-claim, Challenge, List
- [x] Hooks are rewritten as templates for my niche, under 18 words, not copied
- [x] The last 40 bank hooks are passed in the prompt so new ones don't repeat them
- [x] Appended to `hook-bank.json` with views/multiple/date; no duplicates (normalised text)
- [x] New topics added to the content map as `proven` with proof

### S3.2 Content map seed and strategy agent
Status: done (2026-12-03) · Depends on: S3.1
- [x] `seed` command adds my already-posted videos (from S2.2) as `made`
- [x] `prompts/strategy.md` follows the 4 rules (proven first, never repeat, "would a non-engineer care?" with a twist, obey all lessons)
- [x] Inputs: content map, lessons, today's outliers, my performance summary; output `{ topic, angle, twist, why }`
- [x] If nothing in the map is good, it may invent a new topic that fits the niche
- [x] Chosen topic set to `today` in the content map

### S3.3 Script agent and validator
Status: done (2026-12-03) · Depends on: S3.2
- [x] Hook chosen **at random from the top 5** of the bank by multiple (fallback hook if the bank is empty)
- [x] `prompts/script.md` rules (from the reference production guide): line 0 = hook, 4–5 s, an impossible or personal claim then a question · lines 1–2 put the viewer inside the problem with a physical picture · lines 3–8 the mechanism, one tiny visual step per line · around line 9 the twist ("But here's the part everybody gets wrong.") · then proof or consequence · last line is a half sentence that runs back into line 0 · simple spoken words, talk to "you", concrete numbers, sound words ("Clunk." "Nope.") · never claim more than a source says ("researchers found", "the main suspect") · markup `[spoken|SHOWN]` (e.g. `[G P S|GPS]`, `[nineteen eighty one|1981]`, a lone letter A as `[eigh|A]`) · no brand logos, brand names only as words · obey every lesson
- [x] Schema `{ slug, title, lines: string[] }`
- [x] `lib/scriptCheck.ts` (code, not AI): 12–16 lines, word count within range (counting `[spoken|SHOWN]` as spoken), last line doesn't end with a full stop, no line over 22 words
- [x] If the check fails: one automatic retry with the failures listed, then fail the step
- [x] Tests for the validator

### S3.4 Fact-check loop
Status: done (2026-12-04) · Depends on: S3.3
- [x] `prompts/factcheck.md`; `ask()` with WebSearch + WebFetch allowed; schema with `pass`, `flags[{ line, problem, fix, severity }]`, `sources[]`
- [x] Major flags → script rewrite (revision prompt): change **only** the flagged lines using the suggested or softer supported wording (or cut the claim), keep every other line, slug and title, add no new facts, stay within `maxWords` (make fixed lines shorter); max `script.maxRewrites`, then fail
- [x] Minor-only flags are logged, not blocking
- [x] Sources stored in the run file

### S3.5 Style agent
Status: done (2026-12-04) · Depends on: S1.5
- [x] Picks the configured style least used in the last `styles.length` posts; plain code; logged

### S3.6 Plan command and prompt tuning
Status: blocked (owner check M1: run `plan` on 3 different days; built and verified 2026-12-04) · Depends on: S3.4, S3.5
- [x] `plan` runs research → hooks → strategy → script → factcheck → style and prints title + numbered lines + fact-check summary + cost
- [ ] **Owner check (M1):** run `plan` on 3 different days; iterate prompts until the owner would post the script

### S3.7 Conclusive ending
Status: done (2026-12-05) · Depends on: S3.3, S4.4
The owner: explainers felt half-finished. Every Short is a small complete story with a happy ending, not a loop.
- [x] Strategy also returns `takeaway`: the one complete idea the viewer leaves with (old runs fall back to the twist)
- [x] Script prompt: the hook asks a question this Short answers; mechanism without gaps; twist; resolution of the opening problem; the last line is the takeaway as one complete sentence. No loop, cliffhanger, "part 2" or call to action
- [x] Checked in code: the last line ends with `.` or `!` (not `?`, `…` or a half sentence); revise, edit and fact-check prompts keep it (the takeaway is fact-checked like any claim)
- [x] New `Takeaway` scene (check mark + the lesson) on the last line; `LoopEnd` stays valid only so older episodes can be edited
- [x] Hooks must ask something a Short can fully answer; dashboard format says "explainer Short"
- [x] **Owner check:** a `plan` on an explainer topic (e.g. "What are tokens in AI") reads as complete, and its video ends on the Takeaway scene
