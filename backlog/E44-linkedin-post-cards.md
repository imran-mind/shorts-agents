# E44 · LinkedIn posts as paginated cards with a detail view

[← Backlog](../backlog.md)

**Phase:** 32 · **Goal:** the LinkedIn **Content calendar** becomes a **card list** of posts: each card shows the post's status, title and picture; a card opens the post's details with what it cost and its metadata; the list loads a page at a time · **Milestone:** every LinkedIn post is listed as a card with the right status, a card shows its details and cost, and the list loads one page at a time
Source: GitHub epic imran-mind/shorts-agents#150 (stories #146–#149).

Adapted to this repo:
- **The page keeps its route** (`/dashboard/li-calendar`, the workspace's home), renamed **Posts** in the menu. Old calendar links still work: `?add=<day>` opens New post, `?post=<id>` opens that post's details.
- **New statuses** `drafting` (In progress: the AI writes it and draws its picture) and `failed` (with `error`). A post left drafting for 15 minutes (its process ended) reads as failed. The tick tries a failed draft again, like an idea.
- **Costs per step** (`costs`: text drafts and rewrites, the picture, each with its model) and the **status history** (`history`) are kept from now on. Older posts show their total and a history built from their dates.
- Pages are cut in the API from the user's posts (a user has tens to hundreds), not in MongoDB.

### S44.1 Post cards list replaces the calendar (#146)
Status: done (2026-12-22) · Depends on: none
- [x] The Content calendar view is replaced by a list of cards (`pages/linkedin/PostsPage.tsx`; the calendar page is gone, its idea form is `IdeaForm.tsx`).
- [x] Each card shows the title (what it's about, else the text's first line), the picture's thumbnail and a status badge.
- [x] Newest day first (`GET /api/linkedin/posts/list`, `pageOf()`).
- [x] A post with no picture shows a placeholder that says why, never a broken image.
- [x] Phone and desktop widths (`e2e/mobile.spec.ts` covers the page).

### S44.2 Status labels and filters (#147)
Status: done (2026-12-22) · Depends on: S44.1
- [x] Idea, In progress, Pending approval, Approved, Posted, Failed (with the reason).
- [x] Each has a label, a colour and a sign (`STATUS_SIGN`), readable without colour.
- [x] Filter chips: All and one per status, with counts.
- [x] Failed cards show the reason and Retry (`POST /api/linkedin/posts/draft` takes a failed post).
- [x] Status updates without a reload (the list polls every 15 s, every 4 s while a post is in progress).

### S44.3 Post detail view with cost and metadata (#148)
Status: done (2026-12-22) · Depends on: S44.1
- [x] A card opens `/dashboard/li-post?id=` (`GET /api/linkedin/posts/one`); Back returns to the same page, filter and scroll position.
- [x] Full text, the full picture, the post type, the status and its history.
- [x] Cost per AI step (text, picture) with its model, the text and picture sums and the total.
- [x] Models used, created / approved / posted times, hashtags, the user's notes, where the topic came from.
- [x] No ids, prompts (the picture brief included) or keys.
- [x] Missing values say "Not yet" or "None".

### S44.4 Pagination for the post list (#149)
Status: done (2026-12-22) · Depends on: S44.1
- [x] 12 cards a page (`LI_PAGE_SIZE`).
- [x] Previous and Next, with "Page n of m · total".
- [x] The page (and filter) are in the address, so Back from a post returns to the same page.
- [x] A new filter goes to page 1.
- [x] The count is worked out on every load; a delete that empties the last page moves to the new last page.
