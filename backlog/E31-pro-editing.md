# E31 · Pro-editor motion quality (issue #15)

[← Backlog](../backlog.md)

**Phase:** 28 · **Goal:** every video feels cut by a skilled editor: smooth motion, a hook that lands in the first second, a visual change every 2–4 s on the voice's words, and kinetic captions · **Milestone:** in a side-by-side review the owner prefers the new videos to the classic ones

**Codebase findings.** Videos render with Remotion (`backend/video`) at 30 fps from the script, the scene plan and word-level timestamps (Kokoro, Google, Fish and Sarvam all give word timing: `video/src/timing/<id>.json`). Each script line is one scene, cut at the line's first word. Before E31, the camera never moved: a scene sat still between its entrance spring and its cue. One caption look (a box with a pill on the word being said). Remotion is still the right renderer: everything here is React and its `spring`/`interpolate`, with no new tool and no render cost beyond a CSS transform.

**The engine.** `backend/src/lib/editing.ts` holds the presets as data (no imports; the backend, the dashboard and the video engine read it): the editing styles Classic (the engine off), Clean, Energetic, Cinematic and Storytelling (pacing, punch-ins, hook, Ken Burns, captions, emphasis), the caption styles Box, Pop, Karaoke and Bold outline, and the easing presets. `video/src/pacing.ts` makes the edit decisions as JSON (`editDecisions`: a cut back to 100% at every line, then punch-ins and punch-outs on word starts in a varied rhythm) and the camera's zoom at any time (`zoomAt`). `Camera.tsx` applies it to the art only, clipped above the captions. The feature flag is `sections.editingStyle` in `config/features.yml`: when it is off, every new video renders the classic way. Old videos have no `editing` in their script file and stay classic.

### S31.1 Smooth motion foundation
Status: done (2026-12-10)
- [x] One motion config: easing presets (cubic-bezier) and springs in `lib/editing.ts`, as Remotion easings in `video/src/motion.ts`. The camera's moves are eased, never linear.
- [x] Ken Burns: each scene zooms slowly across its length (2.5–5% by style), so a held frame never sits still.
- [x] 30 fps throughout, as before (every frame is computed from the frame number, so nothing is dropped or duplicated).
- [ ] A 60 fps option and motion blur on fast moves (`@remotion/motion-blur` is a new library: needs the owner's approval).

### S31.2 Hook-first opening
Status: done (2026-12-10)
- [x] Frame 0 shows line 0's scene (no fade from black, no logo), punched in (108–120%), snapping to 100% in 8–16 frames.
- [x] The script prompt: line 0 starts mid-action with the claim, never a greeting, "in this video" or the channel's name.

### S31.3 Pacing and pattern interrupts
Status: done (2026-12-10)
- [x] Cuts stay on the voice's line starts (word timestamps). Inside a line, a punch-in or punch-out lands on a word's start, never mid-word, every 2–4 s by style.
- [x] Varied rhythm: each style cycles through gap multipliers (never a metronome). No beat in a line's last 0.6 s.
- [ ] Trim silences and dead air from the narration (needs audio editing of the voice track; later).

### S31.4 Professional transitions
Status: todo
- [ ] 8–12 transitions (whip pan, zoom-through, light leak, luma fade…) picked by context; most cuts stay hard cuts.

### S31.5 Kinetic captions
Status: done (2026-12-10)
- [x] Word by word from the word timestamps: the word being said pops (a spring) and takes the accent; numbers, ALL-CAPS words and the line's cue word are emphasized; at most 2 lines in the caption band.
- [x] A stroke and shadow (Karaoke, Bold outline) or a box (Box, Pop); Bold outline reveals words one by one.
- [x] Devanagari: Noto Sans Devanagari (in the image's fonts-noto-core), a taller line, no breaks inside a word.
- [x] Video settings → Captions (4 styles, or the editing style's own).
- [ ] Captions move up when the creator avatar is on (waits for the avatar, issue #14).
- [ ] The owner checks a Hindi video's captions on a real render (this build machine has no Devanagari font).

### S31.6 Sound design
Status: todo
- [ ] Beat-detected music, SFX (whoosh, pop, riser) with license info, loudness at about -14 LUFS. Needs licensed SFX assets and the owner's choice of source.

### S31.7 Visual polish and color
Status: todo
- [ ] One color grade across scenes, optional grain or vignette, the brand style per user, smart crop of images.

### S31.8 Endings
Status: todo
- [ ] A loop-friendly ending or a short CTA (the channel's rule today: the last line states the takeaway, no CTA; the owner decides).

### S31.9 Editing style presets
Status: done (2026-12-10)
- [x] Clean, Energetic, Cinematic, Storytelling (and Classic = off), as data in `lib/editing.ts`: a new preset is one entry, no code change.
- [x] Video settings → Editing style (cards); each video pins its style on the run (`run.editing`) and in its script file, so edits, re-renders and the 16:9 switch keep it.
- [ ] Override per video on Create (later).

### S31.10 Quality checks and performance
Status: todo · Depends on: S31.1
- [x] The engine can be turned off with a feature flag (`sections.editingStyle`).
- [ ] Automated QA after render (fps, A/V sync, loudness, black frames, caption overlap) and the render time measured against classic.
- [ ] Before/after renders of 3 sample scripts (Hindi, English, with avatar) for the owner's side-by-side review. Studio has `placeholder-edit-<style>` compositions to compare the styles now.
