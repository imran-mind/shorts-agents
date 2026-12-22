# E19 · Just connect YouTube (the site's shared YouTube app)

[← Backlog](../backlog.md)

**Phase:** 16 · **Goal:** a user does nothing but press Connect YouTube, sign in to Google and tick the permissions; the system then researches, uploads (only what they approve), reads stats and replies on their channel · **Milestone:** a new user with no keys connects their channel on lets-gosocial.com and a research run works

Owner decisions (2026-12-09):
- **The site's app by default:** one Web application OAuth client and API key for the whole site (`SHARED_YT_*`, server settings, never a user's key). A user's own Google app stays possible, under "Advanced".
- **Why a fair share:** YouTube quota counts per Google project, so everyone on the shared app spends the site's one daily quota (10,000 units by default; an upload costs about 1,600) until Google raises it.

Owner-only, outside the code:
- Put the Web client and an API key in `deploy/prod.env` as `SHARED_YT_*`, then a new secret version and a deploy (`deploy/GOOGLE-APP.md`).
- Google verification and the YouTube quota audit (S19.4).

### S19.1 The site's YouTube app
Status: done (2026-12-09) · Depends on: S15.8
- [x] `SHARED_YT_CLIENT_ID`, `SHARED_YT_CLIENT_SECRET`, `SHARED_YT_API_KEY` are server settings: never a user's saved key, never shown, never in Claude's env.
- [x] `envFor` fills `YT_CLIENT_ID`/`YT_CLIENT_SECRET` (together) and `YT_API_KEY` from them when the user saved none, and says which app (`SHORTS_YT_APP=shared|own`); the user's own always wins. Publish, analytics, replies, research and seed work unchanged.
- [x] `youtube-token.json` records the client that made it; refreshing with another client asks to press Connect YouTube again instead of failing at Google.
- [x] `/api/state` `google` says whether the site has an app and which one the user is on; Check my keys says "the site's app"; messages no longer say ".env".

### S19.2 One button in the dashboard
Status: done (2026-12-09) · Depends on: S19.1
- [x] With a shared app: Profile's YouTube card and Setup step 1 show Connect YouTube and one line on what it allows; the own-app form is under a closed "Advanced: use your own Google app".
- [x] Without one: today's form, unchanged.
- [x] Connected: says which app; first-visit setup doesn't count YouTube keys as missing.

### S19.3 A fair share of the site's quota
Status: done (2026-12-09) · Depends on: S19.1
- [x] On the shared app each user gets `YT_SHARED_UNITS_PER_USER` a day (default 3,000); the owner and own-app users get the full 10,000.
- [x] Uploads (1,600) and thumbnails (50) count, not only reads.
- [x] Over the share: a plain message (resets at midnight Pacific; or use your own app); Generate refuses to start when there's no room for an upload.

### S19.4 Google verification and quota, written down
Status: done (2026-12-09) · Depends on: S19.1
- [x] `deploy/GOOGLE-APP.md` (linked from the README): the shared app in `prod.env`; test users while in Testing (7-day connections); verification (Search Console TXT at Hostinger, branding with the privacy and terms pages, scopes and why, demo video); the YouTube quota audit and extension, then raising the share and `publish.auditPassed`.

### S19.5 The YouTube connection kept in MongoDB
Status: done (2026-12-10) · Depends on: S19.1
Owner decision: a lost or rebuilt VM must not disconnect every user, and a user's data should sit in one place.
- [x] With users (MongoDB + `SECRETS_KEY`), Connect YouTube saves the refresh token sealed (AES-256-GCM) in the user's `user_secrets` document (`YT_TOKEN`), never as a file; it is never one of the user's keys, never in `/api/state`.
- [x] A job gets it still sealed in `SHORTS_YT_TOKEN` (`envFor`) and opens it only when it calls YouTube; no agent changes; a user's env never carries anyone else's (the parent's is removed).
- [x] A `youtube-token.json` from before (or from the CLI's `login`) moves into MongoDB the first time the user's env is built, then the file is deleted: nobody reconnects. One sealed with another key is left alone.
- [x] Disconnect (and a new Google app) revokes it at Google and removes it from MongoDB and the folder. Without `SECRETS_KEY` (login off, local) the file stays the place, as before.

### S19.6 No comment replies, and a narrower YouTube permission
Status: done (2026-12-19) · Depends on: S19.4
Owner decision: comments are removed, so Google's verification no longer has to cover `youtube.force-ssl` ("edit and permanently delete your videos").
- [x] The Comments page, Profile → Comments, the Replies step in the graph, `/api/reply`, the `replies` command, the tick's comment check and the "comment GUIDE" line in pinned comments are gone. The pinned comment itself stays (pasted by hand).
- [x] Connect YouTube asks for `youtube.upload`, `youtube.readonly` and `yt-analytics.readonly` only. Channels connected before show "Reconnect YouTube".
- [x] Profiles saved with the old `reply` settings still load.
- [x] The privacy page says what is read, that comments are never read or posted, and that channel details and results go to the AI the user picks.

### S19.7 Connect YouTube for every user, and nobody else's picture
Status: done (2026-12-19) · Depends on: S19.6
Reported by the owner: a second account showed the owner's channel picture, and Connect YouTube asked for app keys.
- [x] A new user no longer starts with the owner's channel picture and id; accounts that have them are cleaned when next opened. A channel the user connected themselves stays.
- [x] `SHARED_YT_*` reach the server (a new version of the `shorts-env` secret), so Connect YouTube goes straight to Google.
- [x] Half a saved Google app falls back to the site's. Without any app, a site that brings the keys says to tell the site owner.

### S19.8 An approved video reaches YouTube
Status: done (2026-12-19) · Depends on: S19.7
Reported by the owner: a video approved in the dashboard was never uploaded.
- [x] Approve in the dashboard runs the tick for that user only (it went through every user, without the site's shared YouTube app, so the upload was skipped as "no YouTube login").
- [x] The tick uploads an approved video whose private copy was skipped or failed (last 3 days, at most 3 tries, never twice, not when it was uploaded by hand).

### S19.9 No Connections section on Profile (issue #86)
Status: done (2026-12-19) · Depends on: S19.8
Owner (2026-12-19): remove the Connections section from Profile & settings; the AI writer choice goes with it (videos pick their AI on Create → Write with).
- [x] Profile has no Connections panel (`#conns`): no AI choice, no spend line, no voice line (Audio settings shows the voice), no key rows. YouTube stays in the card at the top.
- [x] Shared parts stay: `/api/connections/keys`, `/api/secret`, the OAuth callback and every saved key and setting (Audio settings and Set up use them); nothing in MongoDB changes.
- [x] Own keys, the own Google app and Telegram live on Set up (`/dashboard/setup`); Profile links there (`#p-setup`) only when one of those sections is visible (never with the site's keys). Old `?sec=ai|keys|telegram` links open the plain Profile.
- [x] Every "Profile → Connections" message now says "Set up"; the Connections styles are gone; the e2e tests check the new places.

### S19.10 What Google's review asked for
Status: done (2026-12-22) · Depends on: S19.6
Google's OAuth review (22 December 2026): YouTube data must be deleted within 7 days of a disconnect, a deletion request or an account deletion, and the privacy policy must say how sensitive data is protected.
- [x] Disconnect deletes at once everything YouTube told us about the user: the channel on the profile, its Shorts and stats, the genre from its titles, the day's YouTube answers and each video's results. Their scripts and settings stay.
- [x] A connection removed in the user's Google account is noticed by the tick (every 30 minutes) and deleted the same way; other errors never delete anything.
- [x] The privacy page says so (7 days at the latest, account deletion by email within 7 days) and adds "How we protect your data".

### S19.11 Delete profile
Status: done (2026-12-22) · Depends on: S19.10
Owner decision: a user deletes their own account from Profile, without emailing us.
- [x] The last thing on Profile is a red "Delete profile" panel with a warning; the button works only after typing DELETE, then asks once more. The owner (the site itself) doesn't get it.
- [x] `POST /api/account/delete` (`AccountDeleteBody`): revokes YouTube at Google, deletes cloned voices at the provider and the stored videos, then every MongoDB record (account, profile, videos, keys, LinkedIn, login and sessions) and the user's data and archive folders; signs them out. 403 for the owner, 409 while one of their videos is being made or waits.
- [x] Privacy and terms describe it.
