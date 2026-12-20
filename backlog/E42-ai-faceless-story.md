# E42 · AI faceless story template

[← Backlog](../backlog.md)

**Phase:** 30 · **Goal:** a new video template, **AI faceless story**: 12 AI-illustrated 9:16 scenes, each with a slow camera move, crossfades, a scrim and the usual word-highlighted Hindi captions · **Milestone:** with `MOCK_IMAGE_GEN` on, a Hindi AI/tech topic renders end to end with 12 scenes and the run log shows `$0.00`
Source: GitHub issue imran-mind/shorts-agents#108 (the issue's cost, timing and "existing styles unchanged" limits apply).

Adapted to this repo (the issue was written for another stack):
- **Backend is Node 22 + `node:http`**, not FastAPI. Routes change as in `new-api-route`: contract, server, client, tests together.
- **Video engine is Remotion** (`video/`), not a React page. The composition is a new scene type in the scene library, rendered by the generic `Episode` path.
- **It is one template in the gallery** (`backend/config/templates.yml`, `ai-faceless-story`), picked like any other; every other template is unchanged.
- **Mock images are PNG, not WebP.** Pillow is Python and no WebP encoder is in the stack. A PNG gradient written with `node:zlib` needs no dependency.
- **Images come from fal.ai** (`fal-ai/flux-2/flash`) through plain `fetch` with `FAL_KEY`: the site's in platform mode (so the site pays, about $0.06 a video), else the user's own. Owner-approved 2026-12-20 (`tech-stack.md`).

### S42.1 Style choice and visual style in settings
Status: done (2026-12-20) · Depends on: none
Built as: the `ai-faceless-story` template (`visual.style: ai_faceless_story`, reel only) and one setting, `video.visualStyle` (`dark_tech` default).
- [x] The template in `templates.yml` (badge New, description, tags) and `video.visualStyle` in the config.
- [x] Contract (`backend/src/api/types.ts`), settings POST, Zod schemas, and four look pills under the template in Profile → Video templates, saved at once.
- [x] Existing users keep their template.
- [x] Tests: an invalid look is rejected; the value applies to the config; the run pins the look (style tests).
- [x] e2e: pick the template and a look, save, reload.

### S42.2 Script with visual anchor and image prompts
Status: done (2026-12-20) · Depends on: S42.1
Built after the fact check (in the video step), not inside the script call: the fact check may rewrite lines, and the pictures must match the final words.
- [x] `lib/storyboard.ts` + `prompts/storyboard.md` + `storyboardSchema`: `visualAnchor` and one English `imagePrompt` per scene for the final lines; the style step pins the look on the run.
- [x] One image per line, at most 12 (longer scripts share an image between neighbours); a script of 45 s or more has at least 12 lines, so it gets 12 images. Shorter videos get fewer.
- [x] Guardrails in the prompt and in code: no writing, digits or quotes, English only, no repeated scene; up to 3 tries. Phrases copied from the look ("8k", "no text") are dropped in code, and scenes are numbered, so an extra one can't shift the rest.
- [x] `VISUAL_STYLE_PROMPTS` in `lib/looks.ts`; the final prompt is `<scene>. Consistent world: <anchor>. <look>`.
- [x] The style step uses the new style for a pinned run; without a fal.ai key (or mock mode) it falls back to a rotating style with a note.
- [x] Tests for each.

### S42.3 Image service with mock mode and cache
Status: done (2026-12-20) · Depends on: S42.2
- [x] `lib/images.ts` `generateImages()`: pictures in `video/public/images/<eNN>-NN.webp` (the folder Remotion reads), never a remote URL; deleted by cleanup once the episode is archived.
- [x] Mock (`MOCK_IMAGE_GEN=true`): 12 local 1080×1920 PNGs in under 2 s with a gradient, grid, ring and badge per scene; $0.
- [x] Live: `fetch` to `fal.run/fal-ai/flux-2/flash`, 6 at once, 2 retries with backoff, a failed download never pays twice. fal.ai bills $0.005 per **megapixel**, so pictures are 720×1280 (0.92 MP) to stay at about $0.06 a video.
- [x] A scene that still fails, or that the safety check blacks out, reuses a neighbour's picture; a refused key or no credit stops with advice.
- [x] `FAL_KEY` is a user key (encrypted, masked; Set up; hidden in platform mode, where the site's is used), in Check my keys, the privacy page, `.env.example` and the VM's volumes.
- [x] Tests with a mocked `fetch`; e2e for the key. Not checked yet: a live call with a real key (the owner's).

### S42.4 Remotion faceless scene
Status: done (2026-12-20) · Depends on: S42.3
- [x] `video/src/FacelessStory.tsx`, rendered through the same `Episode` path (so the sheet, cover and render scripts work unchanged): zoom in, zoom out, pan right, pan left by scene, eased.
- [x] A 12-frame crossfade; each picture stays under the next until it has faded in, so no cut shows black. Vignette and bottom shade.
- [x] The existing word-highlighted captions at 22–32% from the bottom; a small "AI-generated" label on top; music ducked under the voice as before.
- [x] Hindi captions stay in Roman script (Hinglish), as everywhere in this project: not Devanagari as the issue says.
- [x] Tests for the camera and the timing; a 57 s mock render whose contact sheet was looked at. (Corrected in S42.5: this line first said every frame was checked for black flashes; that check only ran on S42.5's video.)

### S42.5 Pipeline routing, frame check and mock end-to-end
Status: in progress (built 2026-12-20; the 5-minute target is missed) · Depends on: S42.4
- [x] The video step branches on the style (`lib/faceless.ts`): storyboard and pictures while the voice is made; the other styles keep their path.
- [x] The pictures show in the run's video step: each prompt and thumbnail, the count and the cost; an `images` line in the costs and the log.
- [x] Edits redraw only the scenes whose prompt or look changed.
- [x] The frame check has its own prompt for this style and may only swap a broken picture for a neighbour's. It reads the contact sheet before the final render, as for every style, not the MP4; it runs on the configured video model, not Haiku.
- [x] End to end with `MOCK_IMAGE_GEN=true` (real Claude and Kokoro, Hinglish AI topic, `dark_tech`; topic given, so no research, approval or publish): 12 pictures, `$0.00` for images, frame check CLEAN. All 2,046 frames of the first video measured: no black frame, no jump at a cut. A classic run on the same script still plans and renders.
- [ ] Under 5 minutes. **Best run 310 s, 10 s over** (owner's PC, script to cover, 55 s Hinglish target; topic given, so research, approval and publish aren't counted). In order: 467 s and 395 s before the speed work (older code), then 540 s (first run after the merge, with a cold Remotion bundle and no early voice), 356, 348, 341 and 310 s. The final render is the largest part, 127–162 s, and more Chrome workers or chunks didn't reliably shorten it.
  - The lines are spoken into the voice cache during the fact check, with the free Kokoro voice only. Kokoro isn't loaded when every line is cached.
  - A slower word budget for Hinglish on Kokoro (2.65 words a second), so a 55 s target gives about 60 s of voice instead of 68–74 s.
  - The storyboard passes first time in 11 of 12 test calls; before, 3 of 4 failed all three tries.
- [ ] A live run with a real fal.ai key (the owner's).
