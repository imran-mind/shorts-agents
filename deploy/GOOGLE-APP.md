# The site's YouTube app (E19): set up, verify, raise the quota

With a shared YouTube app, a user only presses **Connect YouTube** on Profile and signs in to Google. Let's Go Social
then researches, uploads (only what they approve) and reads stats on their channel. Their own Google app
stays possible under **Advanced**. These are the owner's steps; the code needs nothing more.

## 1. Put the app on the server

1. Google Cloud console, the site's project → **Credentials**:
   - the **Web application** OAuth client `lets-gosocial web`, with one redirect URI: `https://lets-gosocial.com/api/youtube/callback` (keep a separate client for local runs: a `127.0.0.1` address in the verified client slows the review);
   - an **API key** restricted to *YouTube Data API v3*.
2. **APIs & Services → Library**: enable *YouTube Data API v3* and *YouTube Analytics API*.
3. In `deploy/prod.env` (and `backend/.env` for local runs), fill in:
   ```
   SHARED_YT_CLIENT_ID=<client id>
   SHARED_YT_CLIENT_SECRET=<client secret>
   SHARED_YT_API_KEY=<API key>
   YT_SHARED_UNITS_PER_USER=3000
   ```
4. Run `PROJECT=<project-id> bash deploy/setup-gcp.sh` (step 3 adds a new secret version), then re-run **Deploy**.
5. Check it: sign in as a user with no keys. Set up → YouTube should say "No keys needed", and **Check my keys** should say "The site's key".

These values are server settings: they are never shown to a user, never copied into anyone's saved keys, and never reach Claude.

## 2. While the app is in Testing

- Google Auth Platform → **Audience** → **Test users**: add each user's Google account (at most 100).
- A user who isn't on that list is refused by Google at Connect YouTube.
- Google shows "Google hasn't verified this app": choose *Continue*.
- Connections end after **7 days**. Check my keys then says to press Connect YouTube again.

## 3. Verification (open it to everyone)

The YouTube scopes are *sensitive* (upload and manage), so Google reviews the app. This usually takes a few weeks.

1. **Prove the domain**: Search Console → add `lets-gosocial.com` as a *Domain* property. Google gives a TXT record: add it at Hostinger (DNS → TXT, name `@`), then press Verify.
2. **Branding** (Google Auth Platform → Branding):
   - app name *Let's Go Social*, the name the home page shows (Google checks they match), and a 120×120 logo;
   - home page `https://lets-gosocial.com`;
   - privacy `https://lets-gosocial.com/privacy` and terms `https://lets-gosocial.com/terms`. The privacy page has the YouTube API Services section Google asks for (YouTube Terms, Google Privacy Policy, how to revoke, Limited Use, deletion within 7 days of a disconnect or request, and how data is protected). Both were approved on 9 December 2026;
   - authorised domain `lets-gosocial.com`.
3. **Data access**: the three scopes, with a reason for each. They must match `SCOPES` in `backend/src/lib/oauth.ts` exactly (Google rejected a submission with only `youtube.upload` listed, 22 December 2026):
   - `youtube.upload`: uploads the Shorts the user approved to their own channel.
   - `youtube.readonly`: one call right after Connect YouTube (`channels.list`, `mine=true`): the channel's name, handle, picture, description and subscriber count, shown on Profile. Nothing else uses it (the Shorts' titles and view counts are public data read with the site's API key).
   - `yt-analytics.readonly`: reads each uploaded video's results 1, 3, 7 and 30 days after upload (views, likes, shares, comment count, new subscribers, average view percentage), for the Analytics page and the next script. The Analytics API needs only this one.
4. **A demo video** (unlisted on YouTube) showing:
   - signing in;
   - Connect YouTube with the consent screen, with the URL bar showing the client id;
   - a video being made and approved, and the upload;
   - where each scope is used.
5. **Audience → Publish app**, then submit for verification and answer Google's emails.

## 4. More quota

One project has **10,000 units a day** for everyone. An upload costs 1,600 units, a search 100, and most reads 1. Each user on the site's app gets `YT_SHARED_UNITS_PER_USER` units a day (default 3,000: one upload plus research). The owner, and users on their own app, aren't held to that share. Past it, a step stops with a plain message, and Generate refuses to start a video that couldn't be uploaded.

1. Pass the **YouTube API Services audit** (the compliance review of the app). After that, uploads can be scheduled: set `publish.auditPassed: true` in Video settings.
2. Ask for more units with the **YouTube API quota extension form**: how many users, and how many uploads a day each.
3. When Google raises the quota, raise `YT_SHARED_UNITS_PER_USER` in `deploy/prod.env`, then re-run step 3 of setup-gcp.sh and Deploy.
