# E35 · Pick a workspace: Shorts & Reels or LinkedIn posts (issue #49)

[← Backlog](../backlog.md)

**Phase:** 32 · **Goal:** after sign-in a creator picks where they want to grow today: the existing Shorts & Reels studio (YouTube and Instagram) or the new LinkedIn posts workspace, and can switch any time · **Milestone:** a signed-in user lands on the picker, opens LinkedIn, switches back to Shorts from the top-left menu, and the next sign-in opens where they were

**Mockups:** https://claude.ai/artifact/8VN3nWiU4wstKAdQSjFM8f (artboard Main: "Pick a platform"). One login, one plan: the profile and voice are shared across both workspaces.

### S35.1 Platform picker after sign-in (#51)
Status: done (2026-12-11)
- [x] `/dashboard/home` shows "Where do you want to grow today?" with two big cards: **YouTube & Instagram · Shorts & Reels** (opens the existing studio, Video generation) and **LinkedIn · Posts** (opens LinkedIn setup until the profile is done, then its calendar).
- [x] Each card shows a live line: Shorts = videos this month and drafts waiting; LinkedIn = "Setup in 3 minutes" before setup, then drafts waiting for approval.
- [x] Signing in, and opening `/dashboard` with no page, land on the picker; the logo goes back to it.
- [x] Real buttons/links, ≥ 44 px targets, no sideways scroll at 360 px (added to `e2e/mobile.spec.ts`).

### S35.2 Workspace switcher and the LinkedIn menu (#52)
Status: todo · Depends on: S35.1
- [ ] The top-left of the shell shows the current workspace with a ⇄ switch (Shorts & Reels ↔ LinkedIn ↔ all workspaces); phones get it in the top app bar.
- [ ] Inside LinkedIn the menu is its own: Calendar, Drafts (with the count waiting), Profile & voice, Post types & rhythm. The Shorts menu is unchanged.
- [ ] `sections.linkedin` in `config/features.yml` turns the whole workspace off (card hidden, routes 404, links go to the Shorts studio).
- [ ] The last workspace is remembered per user (saved with their settings), so the next sign-in after the first opens it directly; the picker stays one click away.
