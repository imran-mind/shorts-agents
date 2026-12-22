# E36 · LinkedIn posts: a daily post in your voice, approved by you (issue #50)

[← Backlog](../backlog.md)

**Phase:** 33 · **Goal:** a creator sets up their LinkedIn profile once (PDF or Connect with LinkedIn), picks post types and a rhythm, plans ideas on a calendar, gets AI drafts in a Drafts section the day before, refines or edits them, approves them (also from an email), and hands the approved post to LinkedIn · **Milestone:** a user uploads their Profile.pdf, plans a week, gets an approval email for Monday's draft, refines it with their own thoughts, approves it and posts it on LinkedIn from the hand-off screen

**Mockups:** https://claude.ai/artifact/8VN3nWiU4wstKAdQSjFM8f (artboards: LinkedIn setup, Review profile, Post types & rhythm, Content calendar, Drafts, Review a draft, Approval email, Approved hand-off).

**Rules for this epic.**
- **No auto-posting in this phase.** Nothing reaches LinkedIn without the user's approval, and in this phase the user posts it themselves from the hand-off screen.
- Everything the AI writes goes through `ask()` with a Zod schema and a prompt in `prompts/linkedin-*.md`, on the writer the user picked (E21/E23), with its cost recorded per user.
- Data lives in MongoDB, per user: `linkedin_profiles` (one per user: source, captured profile, expertise, pillars, voice, post types, rhythm, notifications) and `linkedin_posts` (one per post: day, type, idea, status, versions, approval, hand-off). Without MongoDB the workspace is hidden.

**Assumptions (not yet confirmed by the owner, 2026-12-11).**
1. **Hand-off, not LinkedIn drafts.** LinkedIn's Posts API creates published posts only (`lifecycleState: PUBLISHED`); it can't put a draft into the member's own LinkedIn drafts. So this phase copies the text, downloads the image or PDF, and opens the LinkedIn composer; the user pastes and presses Post (or saves a draft inside LinkedIn). One-tap publishing through the API (`w_member_social`) is the next phase (S36.12).
2. **The PDF is the real profile source.** Sign In with LinkedIn (OpenID Connect) shares only name, photo and email. Full experience, skills and About come from the profile PDF LinkedIn exports (Profile → Resources → Save to PDF), or from a few lines the user types.

### S36.1 Read my profile from the LinkedIn PDF (#53)
Status: done (2026-12-11) · Depends on: S35.2
- [x] Setup step 1 "Tell us who you are on LinkedIn": drop or choose `Profile.pdf` (PDF only, up to 5 MB, checked by type and magic bytes), with "How do I get this PDF?" help.
- [x] The AI reads the PDF once (Claude reads the file directly; no PDF library) into a schema-checked profile: name, headline, current role and company, years of experience, location, industry, career highlights, skills/expertise, and 3 suggested content pillars.
- [x] Saved to `linkedin_profiles` for that user; the PDF itself is deleted after reading. "Or write a few lines about your work" is the fallback when there is no PDF.
- [x] Another user can never read or overwrite it (tested with two users).

### S36.2 Review what we captured (Profile & voice) (#54)
Status: done (2026-12-11) · Depends on: S36.1
- [x] Setup step 2 shows the captured profile with every field editable, the expertise chips (× to remove, + Add), the content pillars (edit, add, remove) and Voice & audience: language (English, Hindi, Hinglish), tone, who should read the posts, and "Never post about".
- [x] "Upload a newer PDF" re-reads it and keeps the user's own edits to voice and pillars.
- [x] The same page is **Profile & voice** in the LinkedIn menu; "Looks right, next →" saves and goes to step 3.

### S36.3 Connect with LinkedIn (#55)
Status: todo · Depends on: S36.1
- [ ] "Continue with LinkedIn" signs in with LinkedIn (OpenID Connect: `openid profile email`) and saves the name, photo and email to the LinkedIn profile; it says plainly that LinkedIn shares only those, and asks for the PDF or a few lines next.
- [ ] Off until the owner adds `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET` (the button doesn't show), state checked against CSRF, the token never sent to the browser.
- [ ] **[Owner]** create the LinkedIn developer app with "Sign In with LinkedIn using OpenID Connect" and the redirect `https://lets-gosocial.com/api/linkedin/callback`.

### S36.4 Post types and posting rhythm (#56)
Status: done (2026-12-11) · Depends on: S36.2
- [x] Setup step 3: pick the post types that fit (Text only, Image + text, PDF carousel, Multi-image, Poll), at least one.
- [x] Rhythm: days to post (with "N posts a week. 3 to 5 is a good start."), "Have the draft ready by" time, "Ask me for today's thought at" time, and a reminder when not approved (again at 6 PM, next morning, or never).
- [x] "When a draft is ready for my approval, tell me by": Email (on by default) and Telegram (saved now; Telegram messages for LinkedIn drafts come later, email first in S36.9).
- [x] "Plan my first week →" saves, marks setup done and opens the calendar; the same settings are **Post types & rhythm** in the menu.

### S36.5 Content calendar (#57)
Status: done (2026-12-11) · Depends on: S36.4
- [x] Month and week views from today, ‹ › to move, each post on its day colored by status: Idea, Needs your review, Approved, On LinkedIn; the posting days from the rhythm are marked.
- [x] Clicking a day opens "Add a post for <day>": post type (or Let AI choose), "What's it about?", "Your thoughts (optional)"; Save idea.
- [x] Ideas can be edited, moved to another day or deleted; keyboard reachable; works on phones.

### S36.6 AI drafts a post (#58)
Status: done (2026-12-11) · Depends on: S36.5
- [x] "Draft it now" (on an idea) writes the post with the user's writer from their profile, pillars, voice, the idea and their thoughts (`prompts/linkedin-post.md`): text with a hook in the first two lines, within LinkedIn's 3,000 characters, no hashtag stuffing; for Image + text an image brief, for a PDF carousel the slide outline, for a poll the question and 2–4 options.
- [x] The tick drafts each posting day's post by its "draft ready by" time the day before: the day's idea if there is one, else a new one from the content pillars (never repeating a recent topic). Each user's drafts at most once per day.
- [x] The draft is saved as version 1 with status "Needs your review", and its cost on the user's spend.
- Note: the cost is kept on the post (`costUsd`, the AI and its tokens per call); the Spend page does not add LinkedIn posts yet.

### S36.7 Drafts (#59)
Status: done (2026-12-11) · Depends on: S36.6
- [x] The Drafts page lists every post with tabs (Needs review, Approved, On LinkedIn, All) and counts: day, status, type, the first lines, where it came from (calendar idea or pillar), Review, Edit and Delete (with a confirm).
- [x] "+ New post idea" opens the calendar's add form for the next free posting day; empty state "Nothing here. New drafts appear each morning."
- [x] The menu's Drafts count is the number waiting for review.

### S36.8 Review a draft: edit, refine with your thoughts, approve (#60)
Status: done (2026-12-11) · Depends on: S36.7
- [x] "Review your post for <day>" shows a preview as it will look on LinkedIn (name, headline, text with "…see more", the image brief or slides), and "Edit the text" in place.
- [x] "Refine with your thoughts": the user tells the AI what to change or add (with quick chips: shorter, more personal, add a question); it writes a new version; Versions lists each one (v1 AI, v2 with your thoughts, your edit) and any can be restored.
- [x] Change type, Move to another day, **Approve post** (status Approved, time saved) and Delete draft; nobody sees the post until it's approved and handed off.

### S36.9 Approval email (#61)
Status: done (2026-12-11) · Depends on: S36.6
- [x] When a draft is ready and the user has "Email" on, they get "Your LinkedIn post for <day> is ready for your approval" (Gmail SMTP, `lib/mail.ts`): the type, the first lines, **Review & approve** and **Refine with my thoughts**, "Approve by <time> to have it ready", other drafts waiting, and the footer with Notification settings.
- [x] The buttons open the app on that draft: signed in, the review page opens directly; signed out, sign-in first and then the draft. Links carry the post id only, never a session.
- [x] One email per draft; the reminder from the rhythm sends one more if it's still waiting; turning email off stops both.
- Notes: the tick sends them (`lib/linkedinMail.ts`) when SMTP is set; links use the first of `DASHBOARD_ORIGINS`. "Approve by" is 09:00 on the posting day (an assumption until the owner picks a posting time). A post drafted with Draft it now gets no first email (the user is looking at it), only the reminder.

### S36.10 Approved: hand off to LinkedIn (#62)
Status: done (2026-12-11) · Depends on: S36.8
- [x] After approval, "Approved. Now put it on LinkedIn.": **Copy & open LinkedIn ↗** copies the text and opens the LinkedIn composer (web or app), with the three steps explained; "Download image" or the PDF when the post has one.
- [x] "Posted it?": paste the post link (a `linkedin.com` URL, checked) and **Mark as posted** → status On LinkedIn.
- [x] The next phase's "Post it for me" is shown as coming, disabled.
- Notes: the composer is `https://www.linkedin.com/feed/?shareActive=true` (LinkedIn has no documented way to prefill the text, so it is copied and pasted). "Download image / the PDF" showed as coming until S36.11 made the image (the PDF is S36.13).

### S36.14 Every image post has its picture (issue #143)
Status: done (2026-12-22) · Depends on: S36.11
- [x] Post types include **Image only** (`image-only`: one picture with a short caption under 150 characters) beside **Image + text**; new profiles offer both.
- [x] Image + text drafts come with a picture (drawn from the brief when drafted); Image only the same, with no body text beyond the caption.
- [x] Make a new image and Use my own photo stay on both types; existing posts without a picture still open and edit.
- [x] Approve is refused (409) and its button is off while an image post has no picture.

### S36.11 AI images (#63)
Status: done (2026-12-12) · Depends on: S36.8
- [x] An Image + text post gets an AI picture from its picture idea (the brief) when it is drafted (Draft it now or the tick); a refine that keeps the brief keeps the picture, a new brief draws a new one, and the user's own photo is never replaced.
- [x] Review: the picture in the preview, **Make a new image** and **Use my own photo** (PNG/JPEG/WebP, at most 8 MB); a changed picture sends an approved post back to review; if the AI can't draw it, the draft stays and says why.
- [x] Hand-off: the picture with a real **Download image** (`linkedin-<day>.<ext>`).
- [x] Pictures live in the user's data folder (`linkedin/images/`) and are served only to their owner.
- Notes: the image AI is Google's Gemini image model (`gemini-3.1-flash-image`, about $0.039 a picture, added to the post's cost) over plain `fetch` with `GEMINI_API_KEY` (the user's, else the site's); `LI_IMAGE_MODEL` changes the model. Owner-approved 2026-12-12 (asked "Yeah" to real image generation; Gemini recommended on the decision card). Without a key, drafts come without a picture and Make a new image says so. PDF carousels moved to S36.13.

### S36.13 PDF carousels (#63)
Status: todo · Depends on: S36.11
- [ ] PDF carousels render their slides to a PDF in the site's look, and it downloads on the hand-off screen.

### S36.12 Publish to LinkedIn for me (next phase) (#64)
Status: todo · Depends on: S36.3, S36.10
- [ ] With Connect with LinkedIn and `w_member_social`, "Publish to LinkedIn" posts the approved post now or at a chosen time, one post at a time and only on the user's tap.
