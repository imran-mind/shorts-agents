# E39 · Simpler video making (issues #91, #92)

[← Backlog](../backlog.md)

Status: **done 2026-12-19**. Make a video now asks only for the idea and the angle; everything else comes from the user's saved settings, and no video stops for a script review.

### S39.1 Make a video now uses Video settings
Status: done (2026-12-19)
- [x] Create → Make a video now has no Write with, Layout or Template pickers; only the prompt, "Your angle" and Generate / Let AI pick (a 3D Gadget Showcase default still asks for the gadget).
- [x] `POST /api/generate` from here sends no `layout`, `writer` or `template`: the run takes the layout (`video.layout`), template (`template` in the settings) and AI model (Profile) saved by the user; changing Video settings changes the next video.
- [x] A line "Uses your Video settings" links to Profile → Video settings and names the template (`#gen-settings`).
- [x] e2e updated (layout, writer and template tests check the pickers are gone and the body).

### S39.2 No script approval: the finished video is approved
Status: done (2026-12-19)
- [x] The `review` step is out of the pipeline (`cli.ts` `PLAN`); new runs no longer copy `review.script`; a video goes on from the safety check to the style step.
- [x] Video settings has no "Review the script" checkbox; Your videos no longer counts `review` as a making step.
- [x] A run already waiting for its script review is not stuck: `POST /api/review` still approves it, and if it reaches the `review` step it goes on as approved.
- [x] The safety verdict stays on the draft card; its "review" factor now reads "You approve the finished video before it's posted" (no warning).
- [x] The monetization guide (English + Hindi) says to watch the finished video before approving.
- [x] Tests updated (safety, checkpoint, retry, e2e settings).
