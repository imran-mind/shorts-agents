# E26 · Video templates by channel category (issue #23)

[← Backlog](../backlog.md)

**Phase:** 23 · **Goal:** a creator picks their channel category and a template, and every new video follows that style (script tone, scenes, music) · **Milestone:** the same topic made with three templates gives three clearly different videos, and changing the template later leaves the videos already made as they were

Findings (2026-12-10):
- Video settings is a panel on Profile (`#vset`: language, length, engine, model, layout). Style today is the scene theme (`box-world`, `neon`, `chapters`, `video/src/theme.ts`), rotated per video by the style step, and the music mood picked by the scene plan (`curious`, `upbeat`, `calm`, `tense`). The script tone comes from `prompts/script.md` and the channel profile.
- Of the other epics: layouts (E22) and multi-LLM (E23) exist. The Pro Editing Engine (#15) and the avatar (#14) don't, so a template's editing and caption fields are stored for them and not read yet.
- A template is data: `backend/config/templates.yml` (versioned, checked at start-up by `lib/templates.ts`), not MongoDB, so new categories and templates ship with a deploy and no code change.

Precedence (`lib/templates.ts`): this video's choice > the user's own settings (layout, language, length, voice, AI, brand) > the template > the platform default (Classic Explainer, the behaviour from before templates).

### S26.1 Channel category dropdown
Status: done (2026-12-10) · Depends on: S22.1
- [x] Video settings → Video templates: a "Channel category" dropdown with 25 niches from `templates.yml` (not hard-coded in the UI), each with an icon, a description and English + Hindi labels.
- [x] Searchable (English or Hindi), usable on phones; saved to the user's settings at once (`template.category`), changeable any time.

### S26.2 Template gallery as cards
Status: done (2026-12-10) · Depends on: S26.1
- [x] The category's templates as a card grid (1 column on phones, 2 on tablets, 3–4 on desktops) with a count ("7 styles for Horror & Mystery"); skeleton cards while loading.
- [x] Each card shows an animated preview (drawn in CSS from the template's scene style: it moves on hover on desktops and on its own on touch screens, and stays still with reduced motion), the name, a one-line description, tags, 9:16 / 16:9 badges, languages, Popular / New, and Coming soon.
- [x] A card opens a detail view: a larger preview, the description, what the template controls, and "Use this template"; the selected card has a checkmark.
- [x] 4 templates in each launch category (Education, Tech, Finance, Facts, Horror, Motivation), shared ones in related categories, and 3 universal templates in every category.

### S26.3 What a template controls
Status: done (2026-12-10) · Depends on: S26.1
- [x] The schema (`lib/templates.ts`): script (tone, hook, body, ending, reading level, rules), visual (style, look, grade, overlays), editing (pacing, cuts, transitions, motion), captions (preset, position), audio (mood, music volume, SFX, voice pace), layouts and languages; every field is optional except the style, layouts and languages.
- [x] Read today: the script prompt ("Style of this template", inside the channel's fixed rules), the scene style (instead of the rotation) and the music mood. Editing and caption fields wait for the Pro Editing Engine (#15); the detail view says so.
- [x] A `version` on the file and on each template; `renders: false` marks a style the engine can't make yet (anime, whiteboard, 3D, infographic): shown as Coming soon, never picked.

### S26.4 The template applies to new videos, with a snapshot
Status: done (2026-12-10) · Depends on: S26.3
- [x] The chosen template is the user's default (`template.id`); every new video (Create, Let AI pick, scheduled) keeps a snapshot of it (`run.template`: id, version, name, category, settings) when it starts.
- [x] Changing the template or the file never changes a video already started; the page says "Applies to new videos. Existing videos won't change."
- [x] The draft card and the video list show the template's name.

### S26.5 A different template for one video
Status: done (2026-12-10) · Depends on: S26.4
- [x] Create shows the current template with Change: the same gallery, its category first, any category browsable; the choice applies only to that video (`run --template <id>`); "Use my default" undoes it.
- [ ] "Regenerate with another template" on an existing draft (reusing its research, with cost and time first).

### S26.6 Respecting the user's other settings
Status: done (2026-12-10) · Depends on: S26.4
- [x] The precedence is in code (`lib/templates.ts`); a template never changes the layout, language, length, voice or AI.
- [x] A template not made for the user's layout or language shows a warning on its card and the video still renders.

### S26.7 Admin management and rendered previews
Status: todo · Depends on: S26.2
- [ ] An admin screen to add and edit categories and templates (fields, preview upload, on/off, order, badges); new versions keep old snapshots.
- [ ] Preview clips rendered by our own pipeline for each template, stored in Cloud Storage and lazy-loaded.

### S26.8 Onboarding and analytics
Status: todo · Depends on: S26.4, #22
- [ ] New users are asked for a category and template before their first video (skippable; default: universal).
- [x] New Relic events (E30): `TemplateSelected` (the category and default template, `scope: default`), and `template` / `category` on `VideoGenerationStarted/Completed` (a per-video override shows as a Started template that differs from the default).
