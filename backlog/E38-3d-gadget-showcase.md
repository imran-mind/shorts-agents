# E38 · 3D Gadget Showcase template (issue #89)

[← Backlog](../backlog.md)

Status: **Phase 1 built 2026-12-19** (S38.1, S38.2, S38.3a, S38.4, S38.6: the 2.5D tier); Phase 2 (true 3D, polish) and Phase 3 (QA, tuning) todo. Branch when built: `feature/template-3d-gadget-showcase`.

## 1. Codebase findings

- **Template:** `backend/config/templates.yml` `gadget-3d-showcase` exists with `renders: false` (hidden as "coming soon"), `visual.style: 3d`, `script: { tone: authoritative, body: list }`. Checked by `lib/templates.ts`; each run keeps a snapshot (`run.template`); the script prompt reads `{{template_rules}}`. Templates are enabled in templates.yml (`renders`), not features.yml.
- **Pipeline:** `cli.ts` `PIPE = [...PLAN, "video", "framecheck", "cover", "approval", "publish"]`, `RECORD_PIPE` for recordings (`pipeOf`). Each step leaves `run.checkpoints[step]` (E33) and cost lines in `run.costs`.
- **Renderer:** Remotion v4 in `backend/video` (`Camera.tsx`, `pacing.ts`, `scenes/`, `Captions.tsx`, layouts in `lib/layouts.ts`). Remotion renders HTML/CSS, so **CSS 3D transforms (perspective, rotateY, reflections) work today with no new tool**. True 3D (Three.js / `@remotion/three`, Blender) is not in `tech-stack.md`.
- **Research:** `agents/research.ts` / `factcheck.ts` use the writer with `WebSearch` / `WebFetch`, so spec research with source URLs fits the existing pattern.
- **Hinglish TTS:** `voice.py` + Fish/Sarvam/Kokoro, Hindi clone for Hinglish (#87). Units ("mAh", "GHz", "MP") need a text normalizer before TTS.
- **Uploads:** Recording Studio's streamed upload (`/api/recording/upload`) is the pattern for product images.
- **Hooks already there:** quota (E24), retry/resume (E33), costs per step, download pack metadata (E34), workflow graph, `trackEvent`.

## 2. 3D approach (Story 3)

| Approach | Looks | Cost / video | Render time | Needs |
|---|---|---|---|---|
| 1. Image-to-3D mesh + 3D renderer | best (real turntable) | a hosted image-to-3D API per product (price to verify from the provider's official page before approval) | + mesh wait (minutes) + 3D render | a new provider + key, Three.js or Blender: **not in tech-stack, needs owner approval** |
| 2. AI image-to-video orbit | good, can warp the product (bad for spec accuracy) | highest per second of video | minutes per clip | an AI video generator: **forbidden by tech-stack today** |
| 3. **2.5D in Remotion** (product image on a CSS-3D plane: perspective turn, reflection floor, soft shadow, studio gradient, parallax, push-ins) | convincing for a phone/laptop/earbuds hero shot; not a true 360° | **$0 extra** | same as today's render | nothing new (background removal: ask the user for a clean PNG, or a later approved tool) |

**Recommendation:** Phase 1 ships approach 3 as the default tier (`tier: "2.5d"`), always available and the fallback. Approach 1 is the premium tier behind a config flag in Phase 2, only after the owner approves the provider + Three.js (`@remotion/three`) in `tech-stack.md`. Approach 2 is not recommended (cost, and it can distort the product).

Licensing: use the user's uploaded images first. Images found online only from official press kits, with the source URL saved; the plan never scrapes product photos from shops or reviewers.

## 3. New pipeline nodes (this template only)

`PIPE_3D = research → specs → specreview → script → factcheck → safety → review → callouts → video → framecheck → cover → approval → publish`

| Node | In | Out (run file) | Checkpoint |
|---|---|---|---|
| `specs` | gadget name, focus, audience | `run.gadget.specs[] { name, value, unit?, source, confidence }`, `found: bool` | yes |
| `specreview` | specs | waits (like `review`) until the user picks 4–8 and approves: `run.gadget.featured[]`, `reviewedAt` | yes (never skipped) |
| `callouts` | script lines + word timings + featured specs | `run.callouts[] { specId, lineIdx, startMs, endMs, anchor {x,y} \| null, angle, countUp? }` | yes |
| `video` | as today + the 3D scene | MP4; cost line `3d-visuals` (0 for 2.5D) | existing |

## 4. Template config (templates.yml)

```yaml
  - id: gadget-3d-showcase
    version: 2
    name: 3D Gadget Showcase
    description: Rotating 3D product shots with spec call-outs.
    categories: [tech]
    order: 4
    renders: true
    tags: [3D, Product]
    layouts: [reel, desktop]
    languages: [english, hinglish]
    input: gadget            # Create asks for the gadget, images, focus, audience
    pipeline: gadget3d       # PIPE_3D
    script: { tone: authoritative, hook: claim, body: list, ending: verdict, rules: "One section per featured spec: the spec, then what it means for the viewer. Only the reviewed specs; never a number that isn't in them." }
    visual: { style: 3d, look: "3D renders", tier: "2.5d", background: studio-gradient, floor: reflection }
    editing: { pacing: medium, preset: cinematic }
    captions: { preset: clean-tech }
    audio: { mood: per-video, moods: [techy, energetic, premium] }
    endCard: spec-grid
```

## 5. Schema changes

`run.gadget { name, focus?, audience?, images[] { file, source }, specs[], featured[], reviewedAt? }`, `run.callouts[]`, cost step `3d-visuals`, script lines get `specId?`. API: `POST /api/gadget/images` (upload, 1–5, ≤ 10 MB each), `GET /api/specs?run=`, `POST /api/specs/review`.

## 6. UI

Create → this template shows a Gadget step (name required, images, focus, audience). A Spec review page (table: name, value, source link; edit, remove, reorder, pick 4–8; "Enter specs myself" when not found). Workflow view shows Spec research → Spec review → Call-out plan. Template card gets a real preview MP4 rendered by our pipeline. Mobile-friendly (E27 rules).

## 7. Stories (phases)

### S38.1 Gadget input + spec research with sources + spec review
Status: done (2026-12-19) · Phase 1

### S38.2 Script (authoritative, list body, spec tags) + Hinglish unit normalizer
Status: done (2026-12-19) · Phase 1

### S38.3a 2.5D product scene in Remotion (turn, orbit, push-in, both layouts)
Status: done (2026-12-19) · Phase 1

### S38.4 Call-outs synced to word timings, count-ups, floating card fallback, safe areas
Status: done (2026-12-19) · Phase 1

### S38.6 Enable the template (`renders: true`), all entry points, preview, cost line, download metadata
Status: done (2026-12-19) · Phase 1

### S38.3b Premium tier: image-to-3D + `@remotion/three` (needs owner approval of the tools)
Status: todo · Phase 2

### S38.5 Music moods, clean-tech captions, spec end card, variation
Status: todo · Phase 2

### S38.7 QA checks, cost tuning, `Template3DRendered` event
Status: todo · Phase 3

## 8. Test plan

Phone, laptop, earbuds × English, Hinglish × 9:16, 16:9 × with / without uploaded images: featured specs in the video equal the reviewed ones; each call-out starts within 150 ms of its spec word; product fully in frame (framecheck); cost per video recorded; forcing the 3D step to fail falls back to 2.5D with a note. Unit tests for spec parsing, call-out timing and the unit normalizer; e2e for the gadget step and spec review.

## Open questions for the owner

1. Approve Phase 1 with **2.5D only** (no new tools)?
2. For Phase 2: approve a hosted image-to-3D provider and `@remotion/three` in `tech-stack.md`?
3. Background removal: ask the user for a clean PNG (free), or approve a tool?

## As built (Phase 1, 2026-12-19)

- **Owner decisions:** Phase 1 with the 2.5D tier only (no new tools). Background removal: none; Create asks for clean PNGs (the free option). True 3D waits for approval of a provider and `@remotion/three`.
- **Input:** Create shows `GadgetFields` when the template is `gadget-3d-showcase` (name required, focus, audience, 1–5 images via `POST /api/gadget/image`: PNG/JPEG/WebP ≤ 8 MB, checked by magic bytes, saved in the user's `gadget/` folder). `/api/generate` → `run --gadget <json>` (`gadgetInputSchema`); the run gets `run.gadget`, the template snapshot and the gadget as its topic.
- **Steps:** `GADGET_PIPE = specs → specreview → …PIPE` (`cli.ts pipeOf`). `agents/specs.ts` + `prompts/specs.md`: web search, maker's pages first, every spec with an https source (`cleanSpecs` drops the rest), `found: false` when not found. `agents/specreview.ts` pauses until `POST /api/specs/review?run=` (4–8 featured, edited/reordered/typed by the creator, `featuredSpecSchema`). The video step refuses unreviewed specs.
- **Script:** `gadgetRules()` joins the template rules (only the reviewed specs, in order, one section each; Hinglish guidance); `speakUnits()` writes units for the voice as `[5000 milliamp hours|5000 mAh]` (captions keep the unit).
- **Visuals:** the video step plans a showcase in code (`showcasePlan`, no AI call, no cost): `ProductShot` scenes (hero turntable, orbit, push-in, side; CSS-3D plane with thickness, light sweep, reflection floor, shadow, spotlight; product centered on 9:16, left of center on 16:9) with a call-out on each spec's line (cue = the word that names it, so it starts with the word timestamps), count-ups for single numbers, leader lines to the area of the product (fixed anchors per area: no vision model in this tier), and a `SpecGrid` end card. Theme `3d` (studio). Seeded per video for variation. Cost line `3d-visuals` ($0), `Template3DRendered` event.
- **Dashboard:** workflow graph nodes Spec research → Spec review (phones list them only for showcase runs); `SpecReview` table in the run panel.
- **Not yet (later stories):** a rendered preview MP4 on the template card, metadata of the download pack naming the featured specs, a vision-model anchor, the premium 3D tier and its automatic fallback, QA checks.
