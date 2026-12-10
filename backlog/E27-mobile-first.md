# E27 · Professional on every phone and tablet (issue #17)

[← Backlog](../backlog.md)

**Phase:** 24 · **Goal:** every page, from the landing page to each dashboard screen, feels like a polished app on phones and tablets, and desktops stay as they were · **Milestone:** `frontend/e2e/mobile.spec.ts` passes at 360–1280 px and the owner uses the dashboard from their phone for a day

Audit (2026-12-10, `mobile.spec.ts` at 360, 375, 390, 430, 768, 1024 and 1280 px; screenshots of every key route at 375/768/1280 in `test-results/screens/`):
- **P0:** the dashboard's sidebar became a cramped top strip on phones: icons only, the current page's label overlapping its neighbours, Log out wrapping onto two lines. The workflow graph was too small to tap at 375 px (nodes 41×13 px).
- **P1:** Profile scrolled 3 px sideways at 360 px, Comments 1 px at 360 and 13 px at 1280. Many controls were 32–42 px tall (Edit, Copy, the AI dropdowns, the layout toggle, the weekday chips, the week arrows). Inputs were 13–15 px, so iOS zooms in on focus. Landing footer links were 17 px tall.
- **P2:** no web app manifest; no `viewport-fit=cover` or safe areas; `100vh` heights; one video player without `playsinline`.
- **Already fine:** the landing page's hamburger menu and single-column sections (E20); the sign-in form (email + one-time code with the right `type`, `inputMode` and `autocomplete`); the drafts grid; the voice recorder. The dashboard has no modals, tables or timeline editor yet; the Recording Studio (#16) and avatar (#14) don't exist.

Approach: the dashboard's one stylesheet (`ui/app.css`) and one shell (`app/Shell.tsx`), so every page changes at once. Breakpoints: phone < 768 px, tablet 768–1023 px, desktop ≥ 1024 px (unchanged).

### S27.1 Mobile audit
Status: done (2026-12-10)
- [x] Every route at 360–1280 px: sideways scrolling, tap targets, input text size; P0/P1/P2 above; screenshots at 375/768/1280.

### S27.2 Responsive foundation
Status: done (2026-12-10) · Depends on: S27.1
- [x] One breakpoint system; `viewport-fit=cover` with `env(safe-area-inset-*)` on the top and bottom bars; `dvh` heights.
- [x] On phones every control is at least 44 px tall and inputs are 16 px (no iOS zoom); every hover has a pressed state.

### S27.3 Dashboard navigation
Status: done (2026-12-10) · Depends on: S27.2
- [x] Phones: a bottom tab bar (Create, Generation, Drafts, Profile, More) with the active tab highlighted; More opens a bottom sheet with Analytics, Comments, Users (owner) and Log out, closed by navigating, Escape, a tap outside or Close, with the page behind locked.
- [x] A sticky top app bar with the page's title; one video's workflow gets a Back button to your videos.
- [x] Tablets: an icon rail with each section's name as its label and tooltip. Desktops: the full sidebar, as before.

### S27.4 Pages on phones
Status: done (2026-12-10) · Depends on: S27.3
- [x] Video generation lists the steps (state and what each made) instead of the graph; tapping one shows its details.
- [x] No page scrolls sideways at any target width; long names wrap; landing footer and legal links are 44 px tap targets.

### S27.5 Home-screen app
Status: done (2026-12-10)
- [x] `manifest.webmanifest` (name, standalone, theme colour, 192 and 512 px icons), linked with Apple's tags; every video player has `playsinline`.

### S27.6 Real devices and Lighthouse
Status: todo · Depends on: S27.4
- [ ] The owner checks iPhone Safari, Android Chrome and an iPad (keyboard, camera and microphone permissions, rotation, dark mode).
- [ ] Lighthouse mobile ≥ 85 performance and ≥ 95 accessibility on the landing page, sign-in and Create (measured on the deployed site).
- [ ] Upload progress and resumable uploads, and a vertical scene list for the Recording Studio, when #16 adds uploads and the studio.
