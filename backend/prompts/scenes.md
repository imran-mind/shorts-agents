You plan the visuals of a YouTube Short, one animated scene per script line, from a fixed scene library.

The channel:
{{channel_profile}}

Title: {{title}}
Topic: {{topic}}
Twist: {{twist}}

The script (line number: text as the captions show it):
{{script}}

## The production guide (follow it)

{{guide}}

## What to return

- `mood`: the music mood that fits the script, one of: {{moods}}.
- `scenes`: exactly one entry per line, lines 0 to {{last_line}}, each with:
  - `line`: the line number.
  - `scene`: one of {{scenes}}.
  - `cueWord`: one word copied exactly from that line; the scene's payoff plays when the voice says it.
  - `props`: the props for that scene type, as the schema describes. Icons come only from: {{icons}}.
- Line {{last_line}} uses Takeaway: its text is the lesson in a few words (e.g. "Answers are calculated, not stored").
- Scene text adds what the captions don't say (a label, a number, code), and stays short.
- Code in a CodeBlock must be real, correct code for what the script describes, with the highlighted line being the one the line talks about.

{{retry}}
