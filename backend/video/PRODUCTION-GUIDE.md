# Production guide

The visual rules every episode follows. The scene planner, the frame check and the edit loop read this file.
DRAFT: written from the engine's rules. Update it with what the owner learns from their 3 hand-made Shorts (S0.2).

## Canvas

- 1080×1920, 30 fps. The art lives between y 180 and y 1340. Captions own y 1400–1640. Nothing else goes below y 1340.
- Keep 80 px clear on the left and right (YouTube's buttons sit on the right).
- The top 180 px is for the style's progress bar or chapter label only.

## One scene per line

- Every script line is exactly one scene. The scene starts when the line starts (line 0 at frame 0) and holds until the next line.
- The scene's main object is fully visible from its first frame (by ~0.05 s): no fade from empty, no blank frame, ever.
- The scene's payoff (the badge, the winner, the count, the next step, the bad line of code) plays on the **cue word**: the word in the line where the viewer should look. Pick the word that names the thing, not "the" or "and".

## Picking scenes

| Scene | Use it for |
|---|---|
| BigText | a punchy claim or a reveal (≤ 40 characters; optional subtitle on the cue) |
| IconPop | one concrete thing: a server, a token, a lock, a bug (icon + label, optional badge) |
| Compare | two approaches side by side; the winner lights up on the cue |
| NumberCounter | any number worth feeling: it counts up on the cue |
| Steps | a sequence of 2–4 short steps (a request flow, a fix) |
| CodeBlock | real code the viewer should read: ≤ 8 lines, ≤ 34 characters each, one highlighted line, verdict good or bad |
| QuestionCard | the hook's question, or a "so why…?" turn |
| Takeaway | the last line only: the lesson in a few words, with a check mark |
| LoopEnd | older episodes only (their last line looped back to line 0); never in a new plan |

- Line 0 (the hook) gets the strongest visual: usually BigText, QuestionCard or CodeBlock.
- The twist line (around line 9) gets a scene that changes the picture: Compare, CodeBlock with a "bad" verdict, or BigText.
- The last line always uses Takeaway. Its text is the lesson, short and plain ("Answers are calculated, not stored").
- Never use the same scene type more than twice in a row. Use at least 5 different scene types in an episode.
- Show the idea, don't repeat the caption: the captions already show every word, so scene text adds a label, a number or code, not the sentence again.

## Text

- Scene text is short: labels ≤ 30 characters, BigText ≤ 40. If it doesn't fit, it's too long; cut words.
- Code must be correct and plausible for the stack named in the script. No made-up APIs.
- No brand logos or product screenshots; products appear only as plain words.

## Colors and styles

- Colors come from the style's theme only: box-world (cream grid, black boxes, orange), neon (dark, cyan/pink glow, progress bar), chapters (navy stripes, yellow chapter label).
- Green means good, red means bad; nothing else uses them.

## Motion

- Entrances are a quick scale from 94% to 100%; nothing slides in from off-screen.
- One payoff per scene, on the cue word. A slow drift keeps held frames alive.

## A good contact sheet

- Every tile shows a clear main object; no empty or half-loaded tiles.
- Nothing overlaps the caption band; no text runs off the edge.
- Neighbouring tiles look different (scene type, layout).
- Text in tiles is readable even at contact-sheet size.
