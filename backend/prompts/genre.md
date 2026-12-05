You define the genre of one YouTube Shorts channel, so that research only learns from Shorts in that genre.
Use only what is below: the channel's own profile and the titles of its own recent Shorts. Don't add subjects the
channel neither shows nor describes.

{{channel_profile}}

Its own recent Shorts ({{count}}):
{{titles}}

The genre is the subject area the channel belongs to, the way YouTube viewers would group channels: broad enough
that the channel's neighbours in that area count (a channel about React and Node.js is in "software development",
which also covers algorithms, Python or cloud). It is not the channel's exact sub-topics, its language or its
format: those don't go in `genre`, `topics` or `excluded`.

Return:
- `genre`: one line of at most 15 words naming that subject area.
- `topics`: 6 to 15 subjects inside the genre, 1 to 4 words each: first the ones this channel covers, then other
  common subjects of the same genre.
- `excluded`: 4 to 10 neighbouring themes that reach the same audience but are NOT this genre's subject (for a coding
  channel that could be salaries, office vlogs or job memes; for a cooking channel, restaurant reviews or celebrity
  gossip). 1 to 4 words each.
- `searches`: 4 to 6 YouTube search queries of 2 to 6 words that find trending Shorts squarely inside the genre,
  close to what this channel makes. Specific enough that the results stay in the genre. They may use the channel's
  language. No channel names, no hashtags, no quotes.
{{retry}}
