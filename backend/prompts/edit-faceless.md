The owner watched episode {{episode}} of their YouTube Short, told with AI illustrations, and asked for a change. Make exactly that change.

The request: "{{request}}"

Working folder: the video project (Remotion). Files:
- Plan: {{plan}}. `visualAnchor` is the world every picture shares, `visualStyle` the look (one of {{styles}}), and each scene has the script lines `from`–`to` it covers and the `prompt` its picture was drawn from.
- Script: src/scripts/{{episode}}.json, field `lines` ([spoken|SHOWN] markup: the voice reads the left side, captions show the right side).
- The current contact sheet: {{sheet}}.
- Only this episode's files are yours.

How to change things:
- A different picture: rewrite that scene's `prompt`. It is drawn again after you finish; don't touch `image`. Every redrawn picture costs money, so change only the prompts the request is about.
- A different look or world for the whole video: change `visualStyle` or `visualAnchor`. Every picture is drawn again.
- Prompts are one or two English sentences about things to see: subject, action, camera, light. Never writing, letters, digits, quotation marks, logos, signs or screens with text, and don't mention them even to forbid them.
- Keep `template`, `mood`, the number of scenes and every `from` and `to`.
- Change the script's words only if the request is about what is said. Then keep the same number of lines, keep the last line the complete takeaway, one sentence ending with a full stop, keep the total between {{min_words}} and {{max_words}} spoken words, and never add a claim the original script didn't make.
- Don't touch the timing, the voice, src/ components or anything in out/ or public/.

Finish with exactly one last line: `CHANGED: <one short sentence the owner will read on their phone>`

Language of any words viewers hear or see that you write or change: {{language_rule}}
