---
name: new-page
description: Add a page (or a big section of one) to the Shorts Agent React dashboard — route, sidebar entry, page component, pure helpers with tests, and a Playwright test — following the frontend rules (API only, loaders on every write, stable ids, no new libraries). Use when a story adds a dashboard screen or ports one from the mockups.
---

# Add a dashboard page

Paths under `frontend/`. Read `frontend/CLAUDE.md` (rules) and look at the mockups linked in the root `CLAUDE.md`.

1. **Route** — add `[id, "Title"]` to `PAGES` in `src/app/router.ts`. The address is `#/<id>?<params>`; the document
   title becomes `"<Title> · Shorts Agent"` by itself.
2. **Sidebar** — add the id to `NAV` and an icon (24×24 stroke SVG paths) to `ICONS` in `src/app/Shell.tsx`, unless the
   page is off the menu (like `setup`).
3. **Component** — `src/pages/<id>/<Name>Page.tsx` exporting `function <Name>Page({ params }: PageProps)`, rendering
   `<section className="page band" data-page="<id>">` with a `.phead` (h1 + one-line purpose). Map it in
   `src/pages/index.ts`.
   - Data: `useAppState()` for the shared state; `usePolled<T>(path, ms)` for page-only data. Types from `@contract`.
     Need a new route? Use the `new-api-route` skill first.
   - Writes: `post()` inside `<Button action={…}>` (or `busy` on a form's submit) so every save shows its loader.
   - Forms keep edits in local state; never reset them from a poll while the owner is typing.
   - Extra breadcrumb text: `useCrumb("<id>", "…")`.
   - Data is rendered as text; links from data through `safeUrl()`; media through `media()`.
4. **Logic** — formatting, dates, maths go in `src/lib/<thing>.ts` with a `node:test` file next to it.
5. **Styles** — reuse the classes in `src/ui/app.css` (panel, phead, bar, facts, kv, seg, chips…); add new ones there.
   Check phone width (390 px): nothing may scroll sideways.
6. **E2E** — a test in `e2e/dashboard.spec.ts` that opens `/#/<id>` and drives it by ids and accessible names; add
   fixture data in `../backend/test/fixture-server.ts` if needed. Keep ids/labels stable once tests use them.
7. Run the `checks` skill.
