# E20 · Let's Go Social landing page (public site at `/`, app behind `/login` + `/dashboard/*`)

[← Backlog](../backlog.md)

**Phase:** 17 · **Goal:** a first-time visitor to lets-gosocial.com understands in 5 seconds that AI agents run their social media and save them time, energy and money, then signs up · **Milestone:** `/` shows the landing page, `/login` matches it, `/dashboard/*` is protected, and the build has no warnings

Owner decisions (2026-12-09):
- **Framer Motion** (`motion` package; `LazyMotion` + `m` + `domAnimation`) is allowed for the landing page only.
- **Real paths:** the dashboard moves from `#/<page>` to `/dashboard/<page>` on a hand-written History API router (no React Router). Old `#/` links redirect.
- Fonts are self-hosted (Inter, Space Grotesk, JetBrains Mono; OFL), so the site no longer uses Google Fonts.

Owner-only, outside the code:
- Fill in every `TODO(owner)` in `frontend/src/pages/landing/content.ts`: pricing, social links, measured savings, platforms.
- ~~Review the privacy and terms drafts.~~ Approved 2026-12-09; the "Draft" line is removed.

### S20.1 Real paths and the protected dashboard
Status: done (2026-12-09) · Depends on: S19.4
- [x] `lib/paths.ts` (+ tests): areas, `/dashboard/<page>`, old-hash redirect, a safe `next`.
- [x] `router.ts` on the History API (`navigate`, `go`, `useRoute`, `interceptLinks`, `moveLegacyHash`). `Root.tsx` switches by path; the landing page comes with the entry, and sign-in, legal and the dashboard are lazy chunks.
- [x] `AuthGate` sends a signed-out visitor to `/login?next=`; `/login` sends a signed-in visitor (or login off) to the dashboard; logout → `/login`; a 401 → `/login?next=`.
- [x] In-app links and the backend YouTube redirects use `/dashboard/...`.
- [x] e2e URLs moved to `/dashboard/...` and `/login`; `landing.spec.ts` covers the guard, `next`, the old-hash redirect, refresh on a deep path, unknown paths and Back.

### S20.2 Design tokens, fonts, SEO and the landing shell
Status: done (2026-12-09) · Depends on: S20.1
- [x] `pages/landing/tokens.css` (one rebrand file), `site.css`, self-hosted fonts in `public/fonts/`.
- [x] Navbar (glass on scroll, anchors, Sign in + Get started, phone menu with Escape and a focus trap), footer, logo.
- [x] `index.html`: title, description, canonical, OG/Twitter, favicon, theme color, font preloads; `public/` has favicon.svg, icon-192.png, og.png (1200×630), robots.txt and sitemap.xml.
- [x] CSP in `vite.config.ts` and `deploy/Caddyfile`: `font-src 'self'`, no Google Fonts; Caddy caches `/assets` and `/fonts` for a year.

### S20.3 The hero storyline animation
Status: done (2026-12-09) · Depends on: S20.2
- [x] `hero/Hero.tsx` (headline, rotating word, magnetic CTAs) and `hero/Storyline.tsx`: a 4-act SVG loop (the grind → agents take over → created & scheduled → growing, with counters). It pauses off screen and shows act 4 still for reduced motion. It mounts once the browser is idle.
- [x] Full-bleed behind the text from 1100 px, with a dark gradient over it; below the text (square crop) on smaller screens.

### S20.4 Sections below the hero
Status: done (2026-12-09) · Depends on: S20.3
- [x] `sections/Sections.tsx` (lazy): problem → solution, how it works, features (tilt + pointer glow), savings counters, agents, pricing (TODO → "Coming soon"), FAQ (`<details>`), final CTA. Copy comes from `content.ts`; it scrolls to `location.hash` on mount.

### S20.5 Login matches the brand
Status: done (2026-12-09) · Depends on: S20.2
- [x] `LoginPage` on `SiteFrame`, with the same ids and flow; `/signup` says "Create your account"; the legal pages are on `SiteFrame` with path links.

### S20.6 Quality pass, docs, deploy notes
Status: done (2026-12-09) · Depends on: S20.4, S20.5
- [x] Checked at 375, 768, 1280 and 1920 px: no sideways scroll. Lighthouse on mobile: 98 / 100 / 100 / 100; desktop: 100 / 100 / 100 / 100.
- [x] `frontend/CLAUDE.md`, `architecture.md`, `tech-stack.md` (motion, fonts), root `CLAUDE.md` current phase.
- [x] Typecheck, unit and e2e tests pass.
