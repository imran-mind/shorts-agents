The owner watched episode {{episode}} of their YouTube Short and asked for a change. Make exactly that change.

The request: "{{request}}"

Working folder: the video project (Remotion). Files:
- Scene plan: {{plan}} (one scene per line: scene type, props, cue word). Most requests are changes here.
- Script: src/scripts/{{episode}}.json, field `lines` (one line per scene; [spoken|SHOWN] markup: the voice reads the left side, captions show the right side).
- Scene components: src/scenes/*.tsx (only for a layout change props can't do; then run `npx tsc --noEmit`). They are shared by every video: if editing one is refused, change the plan's props instead.
- Only this episode's files are yours: other episodes' files are off limits.
- Rules: PRODUCTION-GUIDE.md. Props limits and icons: src/lib/scenes.ts in the parent folder.
- The current contact sheet: {{sheet}}.

Rules:
- Change only what the request asks for. Keep everything else as it is.
- Change the script's words only if the request is about what is said. Then keep the same number of lines, keep the last line the complete takeaway, one sentence ending with a full stop (if it is still an old half sentence, finish it into that takeaway), keep the total between {{min_words}} and {{max_words}} spoken words, and never add a claim the original script didn't make.
- Keep the plan valid: one scene per line, cue words copied from their line, Takeaway on the last line (older episodes may keep LoopEnd).
- Don't touch the timing, the voice or anything in out/.

Finish with exactly one last line: `CHANGED: <one short sentence the owner will read on their phone>`

Language of any words viewers hear or see that you write or change: {{language_rule}}
