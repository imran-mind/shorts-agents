# E11 · Frontend / backend split

[← Backlog](../backlog.md)

**Phase:** 8 · **Goal:** `backend/` (pipeline + JSON API) and `frontend/` (React dashboard) as separate packages, each with its own CLAUDE.md · **Milestone:** The dashboard runs as two servers and every page works as before

Owner decisions (2026-12-04): frontend in **React + Vite + TypeScript**; **two servers, two ports** (frontend proxies the API, CORS for other origins); the video engine moves to **`backend/video`**; **project skills** in `.claude/skills/`. Design: `architecture.md`.

### S11.1 Architecture and plan
Status: done (2026-12-04) · Depends on: S10.15
- [x] `architecture.md`: the picture, folders, processes and ports, the API contract, data, security, scaling path, testing
- [x] This epic, a row in `backlog.md`; `tech-stack.md` lists React, React DOM, Vite and the Vite React plugin (owner-approved) and npm workspaces

### S11.2 Backend package
Status: done (2026-12-04) · Depends on: S11.1
- [x] `src/`, `test/`, `prompts/`, `config.json`, `.env` + `.env.example`, `data/` and `video/` move into `backend/`; `archive/` stays at the root (`archive.root` = `../archive`). The Python venv was copied (Windows kept a file in the old one open); delete the left-over `video/` folder once it can be
- [x] Root `package.json` is an npm workspace (`backend` now, `frontend` from S11.3) with `test`, `typecheck`, `e2e`, `cli` scripts; `backend/package.json` owns the backend dependencies and scripts
- [x] Saved absolute paths in run files point at the new `backend/video` folder (one-off migration, with a backup); the OS tick is reinstalled at the new path
- [x] The dashboard API code moves to `backend/src/api/` (`server.ts`, `state.ts`, `drafts.ts`) with the contract in `types.ts` (no imports), checked against the real values by `test/contract.test.ts`; the API's default port is 4788
- [x] `backend/CLAUDE.md` (rules, layout, commands, agent contract); root `CLAUDE.md` becomes the map + shared rules; README, prod-vision, tech-stack paths updated
- [x] Unit tests and e2e pass from the root; `npx tsx src/cli.ts status` works from `backend/`

### S11.3 Frontend shell
Status: done (2026-12-05) · Depends on: S11.2
- [x] `frontend/` Vite + React + TypeScript (strict): sidebar (collapsible, remembered), breadcrumb, hash routes for every page, first-visit setup redirect
- [x] API client: typed calls from the contract, the `x-shorts-dashboard` header, a loader on the button that started a write and a top progress bar, state polling that pauses during writes
- [x] Vite proxies `/api` and `/media` to the backend (dev and preview); the backend accepts the frontend origins and CORS from `DASHBOARD_ORIGINS`
- [x] `npm run dashboard` starts the API (4788) and the frontend (4789) together; `frontend/CLAUDE.md`
- [x] The built app sends a strict CSP (preview), proxies keep "this computer only" for keys (a tunnel header is still refused); unit tests for the helpers (`src/lib`) and the API's origin/CORS rules

### S11.4 Profile & settings, Set up connections (React)
Status: done (2026-12-05) · Depends on: S11.3
- [x] Channel profile card (collapsible; Channel, Posting, Comments: Edit → Save / Cancel), Video settings (one Save, Discard, engines), Connections (masked keys, Show / Hide on this computer only)
- [x] Set up connections: steps, Sign in with Google and Find my chat ID with live output, Skip / Done remembered
- [x] The same e2e tests run against the React app (`playwright.react.config.ts`: fixture backend + Vite); tests open the page they check instead of relying on every page being in the DOM

### S11.5 Create videos (React)
Status: done (2026-12-05) · Depends on: S11.3
- [x] Make a video now (prompt or AI pick), run mode (Scheduled / On demand, days, time, daily cap), ideas by date with the + row, edit, delete

### S11.6 Video generation (React)
Status: done (2026-12-05) · Depends on: S11.3
- [x] Node graph with states and live wires, step panels (approve here), Plan / Run / Tick, Reset view, live terminal
- [x] Graph data, wire geometry, step status and terminal parsing are pure helpers in `src/lib` with tests; the contract now has the real fact-check flag fields and `followedUp`

### S11.7 Video drafts, Analytics, Comments (React)
Status: done (2026-12-05) · Depends on: S11.3
- [x] Video drafts: calendar, cards with cost and time, play, approve, reject
- [x] Analytics: KPIs, views chart, what's working, every Short, needs you (with review links)
- [x] Comments: tabs, drafts, post / skip / rewrite
- [x] Chart layout and calendar keys are pure helpers with tests; 23 of 24 e2e tests pass on React (the CSP one needs the built preview: S11.8)

### S11.8 Cut over
Status: done (2026-12-05) · Depends on: S11.4, S11.5, S11.6, S11.7
- [x] The backend serves only `/api/*` and `/media` (no HTML, no static files); the old `static/` dashboard is deleted
- [x] Playwright e2e moves to `frontend/e2e/`, runs a fixture backend + the frontend, and every existing test passes (same names, labels and ids)
- [x] Phone width, no inline script (CSP), no console errors
- [x] The fixture API lives in `backend/test/fixture-server.ts` (`npm run fixture -w backend`), so the frontend never imports backend code; the tests run the built app (`dist-e2e`, `vite preview`) so the CSP is real
- [x] `cli dashboard` is the API alone; README, tunnel notes (now on 4789, `DASHBOARD_HOSTS`) and the CLAUDE.md files updated

### S11.9 Project skills
Status: done (2026-12-05) · Depends on: S11.8
- [x] `.claude/skills/`: build-story (pick, restate, build, check, record), new-agent (schema → prompt → agent → test → pipeline), new-api-route (contract → server → client → tests), new-page (route, nav, page, e2e), checks (typecheck, unit, e2e, what to look at)
- [x] Root `CLAUDE.md` lists them
