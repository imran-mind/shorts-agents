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
