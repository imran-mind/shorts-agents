# frontend/CLAUDE.md

The site: the public Let's Go Social landing page at `/` (E20) and the dashboard at `/dashboard/*`, a React + Vite +
TypeScript app that shows and drives Shorts Agent through the backend's JSON API.
Read the root `CLAUDE.md` first (shared rules, how to work), then `../architecture.md`. The API contract is
`../backend/src/api/types.ts` (imported here as `@contract`).

## Commands

```bash
npm run dashboard                    # (repository root) build, then API on 127.0.0.1:4788 + this app on 127.0.0.1:4789
npm run dashboard -- --dev           # (root) the same with Vite's dev server (hot reload)
npm run dev                          # (frontend/) this app alone on 4789; needs the API running (cli dashboard)
npm run build                        # (frontend/) production build into dist/
npm run preview                      # (frontend/) serve dist/ on 4789 with the CSP headers
npm test                             # (frontend/) node:test for the pure helpers in src/lib
npx tsc --noEmit                     # (frontend/) type check; must be clean before finishing a task
npm run e2e                          # (root) Playwright: the built app + the fixture API, installed Chrome
```

`API_URL` (default `http://127.0.0.1:4788`) is where Vite proxies `/api` and `/media`. `VITE_API_URL` makes the built
app call another API origin directly (that API must list this app in `DASHBOARD_ORIGINS`). `FRONTEND_PORT` changes 4789.
`DASHBOARD_HOSTS` lists host names a tunnel may serve this app under (Vite refuses other Host headers).

## Layout

```
index.html               # the page; no inline script
vite.config.ts           # React plugin, @contract alias, proxy to the API, CSP headers for preview
src/
  main.tsx               # entry: mounts <App/>, imports the stylesheet
  app/
    Root.tsx             # E20: the site switch by path: landing (in the entry), login/signup, legal, dashboard (lazy chunks)
    App.tsx              # the dashboard chunk: login gate, state provider, routes the path to a page, first-visit setup
    Auth.tsx             # AuthGate + useAuth(): login page until /api/auth/me has an email; any 401 returns to it
    Shell.tsx            # sidebar (collapsible icon rail), breadcrumb (useCrumb), top progress bar
    router.ts            # PAGES, TITLE, parsePath, useRoute, go(), navigate(), interceptLinks(): /dashboard/<page>?<params>
  api/
    client.ts            # get/post (dashboard header, 300 ms minimum, in-flight count), media(), q()
    AppState.tsx         # useAppState(): /api/state every 2 s, paused during writes; usePolled() for page data
  pages/                 # one folder per page: profile, setup, create, runs, drafts, analytics, login (/login, /signup; LoginRoute sends a signed-in visitor on), legal (E17: /privacy, /terms, public),
                         # landing (E20: the public site; tokens.css is the one rebrand file, content.ts all the copy, hero/Storyline.tsx the animation, sections/ lazy)
    index.ts             # PAGE_COMPONENTS: route id → page component
  ui/
    Button.tsx           # every action button: spinner + "Saving…" while its promise runs
    app.css              # the design (same classes as the prototype)
  lib/                   # pure helpers (format, calendar math) + their node:test files; voice.ts (what voice a video gets), wav.ts (resample + WAV encode for the recorder)
e2e/                     # Playwright tests (dashboard.spec.ts, landing.spec.ts); the fixture API is ../backend/test/fixture-server.ts
public/                  # served as is: fonts/, favicon.svg, icon-192.png, og.png (share image), robots.txt, sitemap.xml
playwright.config.ts     # builds into dist-e2e, runs vite preview (real CSP) + the fixture API
```

## Rules

1. **Only the API.** Read through `get()` / `useAppState()` / `usePolled()`, write through `post()`. Never read files, `.env` or config; never call YouTube, Telegram or Claude. Types come from `@contract`; don't redeclare API shapes.
2. **Every action shows it's working.** Use `<Button action={…}>` (or `busy` for a form's submit button) for anything that writes or starts a job; never a bare `<button onClick>` that posts.
3. **Forms don't redraw under the owner's typing.** Keep edits in local state; take new server values only when the form isn't dirty or being edited.
4. **Text is text.** Render data as React text; no `dangerouslySetInnerHTML`. Links from data go through `safeUrl()` (https only). Media through `media()`.
5. **Accessible by default.** Real buttons and links, labels on inputs, `aria-label` on icon buttons, `role="status"` on messages, keyboard paths for custom widgets (calendar, graph). Phone width must not scroll sideways.
6. **Keep names stable.** Ids, labels and button names are what the Playwright tests use; change them only with the tests.
7. **No new libraries** beyond React, React DOM and Vite (`../tech-stack.md`): no router, state, UI, chart or CSS-in-JS packages without asking the owner. The one exception: Framer Motion (`motion/react`, `m` + `LazyMotion`) on the landing page only (E20); never import it from dashboard code.
8. **Several users (E14).** `useAuth().me.owner` is false for anyone but the dashboard's owner: with login on (`keysInDb(me)`) everyone, the owner too, sees their own keys only (Setup shows `UserSetup`; the read-only `.env` view is for login off; S19.9, issue #86: Profile has no Connections panel, only a `#p-setup` link to Set up when keys, the own Google app or Telegram show; Set up uses `pages/setup/UserKeys.tsx` (E16): their YouTube app + Connect YouTube, their AI (Claude or OpenAI, model, keys, spend) and their Telegram, editable in place). Components that hold a form are defined at module level, never inside another component's render (the 2 s state poll would remount them and drop what was typed). **E18:** the voice (engine, voices, Fish model, the Google/Fish/Sarvam key and Clone my voice) lives in Profile → Audio settings (`pages/profile/AudioSettings.tsx`, `#aset`, under Video settings); issue #87: the clone screen's Narration language (`#a-clone-lang`, `defaultCloneLanguage`, `canClone` refuses a recording read in another language) shows one clone per language (`p.clones[provider][code]`); Devanagari is in Noto Sans Devanagari (`ui/fonts.css`). The recorder uses `getUserMedia` + `AudioContext` and uploads with `postAudio()`; S18.6: Sarvam's voices come in two dropdowns (English, Hinglish; `sarvamGroups`/`sarvamLabel` in `lib/voice.ts`) and every voice has a `SamplePlay` button (`postForAudio()` → a `blob:` URL); playback is a `blob:` URL (`media-src 'self' blob:` in the CSP). Connect YouTube is a plain link to `/api/youtube/connect` (a navigation, not `post()`); the result comes back as `/dashboard/profile?youtube=…`. **E19:** when `state.google.shared`, `YouTubeKeys` shows only Connect YouTube and `youtubeLine()` (`lib/youtube.ts`); the user's own Google app is under `#google-advanced` (closed unless `using === "own"`).
9. **Paths (E20).** In-app links are plain `<a href="/dashboard/<page>">`: `interceptLinks()` turns same-site clicks into `navigate()` without a reload; code uses `go(page, params)`. The landing page, sign-in and legal pages share `pages/landing/SiteParts.tsx` (logo, footer, `SiteFrame`) and read only `tokens.css`; the dashboard's `ui/app.css` loads with the dashboard chunk.
10. **Login (E13).** Never read or store the session yourself: it is an `HttpOnly` cookie the browser sends. Calls go through `get()`/`post()` so a 401 returns the app to the login page. e2e tests start signed in (the fixture's session cookie in `beforeEach`); use `page.request`, not the bare `request` fixture, for API calls in tests.
11. **Logic out of components.** Formatting, dates and maths go in `src/lib` with a `node:test` file; components stay thin.
12. **Phones and tablets (#17).** Breakpoints: phone < 768 px, tablet 768–1023 px, desktop ≥ 1024 px. The shell gives phones a top app bar and a bottom tab bar (`#tabbar`, More → `#more-sheet`) and tablets an icon rail. Controls are ≥ 44 px and inputs 16 px on phones; a new page must pass `e2e/mobile.spec.ts` (add it to its route list). Don't style the class `main` alone: `button.main` shares it; the content column is `main.main`.
13. **The feature config (E21).** What a settings page offers comes from `useFeatures()` (`app/Features.tsx`, loaded once from `/api/config/public` before any page renders): wrap a section in `<Section id="…">` or check `visible(id)`, build choices with `lib/features.ts` (`modelsOf`, `current`, `fixed`, `optionText`), show one option as a `.fixed` field (with its `.tag`), never a one-item dropdown. Never hard-code providers, models or which sections exist. e2e: the fixture runs everything open; `e2e/features.spec.ts` switches it to the real file.

## New page

Add the id and title to `PAGES` in `app/router.ts`, a nav entry + icon in `Shell.tsx` (unless it's off the menu like
setup), the component in `pages/<id>/`, map it in `pages/index.ts`, and an e2e test. The `new-page` skill walks through it.
