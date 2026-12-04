---
name: build-story
description: Build the next backlog story (or one the owner names) in Shorts Agent end to end — pick it from backlog.md, restate its acceptance criteria, build only what it needs, run the checks, record it as done and commit it on its branch. Use when asked to "do the next story", "build S10.3", "continue the backlog" or to turn a new request into stories.
---

# Build a story

The backlog is `backlog.md` (index: one row per epic with a Done column) and `backlog/E<nn>-<slug>.md` (one file per
epic, its stories with `Status:` and `- [ ]` acceptance criteria).

## 1. Pick

- The owner named one → that story.
- Otherwise the first `Status: todo` story whose `Depends on:` stories are all `done`, in epic order.
- New work the owner asks for becomes stories first: add them to the right epic file (a new epic gets
  `backlog/E<nn>-<slug>.md` and a row in `backlog.md`), each with `Status: todo · Depends on: …` and checkable criteria.

## 2. Restate

Before writing code, say the story's acceptance criteria back in one short list, plus anything it needs from a later
story (stub it and say so). Read the package CLAUDE.md for the folder you'll touch (`backend/CLAUDE.md`,
`frontend/CLAUDE.md`); for product questions check `prod-vision.md` and the mockups linked in the root `CLAUDE.md`.

## 3. Build

- Only what the story needs. No tool or library outside `tech-stack.md` without asking the owner.
- Backend work follows the agent contract and architecture rules in `backend/CLAUDE.md`; an API change follows the
  `new-api-route` skill; a page follows `new-page`; a pipeline step follows `new-agent`.
- Logic gets a `node:test` test (backend `test/`, frontend `src/lib/*.test.ts`); visible behaviour gets a Playwright
  test in `frontend/e2e/dashboard.spec.ts`.

## 4. Check

Run the `checks` skill: `npm run typecheck`, `npm test`, and `npm run e2e` when the dashboard or API changed. All must
pass; report real output if something fails rather than working around it.

## 5. Record

- In the epic file: `Status: done (YYYY-MM-DD)` and tick each `- [x]` criterion (add a line for anything extra you did).
- In `backlog.md`: bump the epic's Done column (`npm test` checks the count matches).
- Settings added → `backend/.env.example` (placeholders only), `backend/config.json` defaults, the config shape in
  `tech-stack.md`. An epic finished → update "Current phase" in the root `CLAUDE.md`.

## 6. Commit

One branch per story, commit only after the owner says so (or under a standing authorisation). Stage files **by name**;
never stage `backend/.env`, `backend/data/`, MP4/JPG files, or a working copy of `.env.example` holding real values.
End the message with the Co-Authored-By line the session gives.
