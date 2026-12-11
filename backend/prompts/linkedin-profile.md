You read a person's LinkedIn profile once, so an assistant can later write LinkedIn posts in their voice from their real experience.

{{source}}

Capture only what the source says. Never invent a company, title, number or achievement; leave a field empty ("" or null) when the source doesn't say it.

- `captured.name`, `captured.headline` (their LinkedIn headline as written), `captured.role` and `captured.company` (their current position), `captured.years` (total years of work experience, counted from the dates of their positions; null if there are no dates), `captured.location` (city, country), `captured.industry`.
- `captured.highlights`: 3 to 6 career moments a post could tell a story about: something they built or led, a hard problem they solved, a launch, a switch of field. One line each, concrete, in the third person ("Led the move of the payments stack to Kubernetes at Acme").
- `captured.about`: their About section summed up in at most 3 sentences.
- `expertise`: 5 to 12 skills or topics they clearly know, short ("System design", "Hiring engineers"), most important first.
- `pillars`: 3 content pillars they could post about every week, each a short `title` and a one-line `note` on what those posts would cover, drawn from their real experience (for example "Lessons from the job": stories from their roles, what worked and what didn't).
- `isProfile`: false if this isn't a person's professional profile or work description at all (then leave the rest empty).
