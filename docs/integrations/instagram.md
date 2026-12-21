# Instagram

Epic #123: connect an Instagram professional account in Profile, then Approve publishes the video there as a Reel.
Built in these stories: #124 connect, #125 status and refresh, #126 publishing, #127 caption, #128 Approve, #129 draft card,
#130 formats, #131 this page.

## Meta app setup (owner)

1. Create a Meta app for **Instagram** (Instagram API with Instagram Login, not a Facebook Page).
2. Add the products and permissions `instagram_business_basic` and `instagram_business_content_publish`.
3. Redirect URI: `https://<your site>/api/instagram/callback` (local: `http://127.0.0.1:4789/api/instagram/callback`).
4. Put the app ID and secret in the server's environment (Secret Manager `shorts-env` on Google Cloud, `backend/.env` locally):
   `IG_APP_ID`, `IG_APP_SECRET`, `PUBLIC_BASE_URL` (the site's public address, so Instagram can fetch each video).
5. Turn the section on in `backend/config/features.yml`: `sections.instagramConnection.visible: true`.
6. Connections need `SECRETS_KEY` (tokens are sealed with it).

## Scopes and accounts

- Scopes asked: `instagram_business_basic`, `instagram_business_content_publish` only.
- Only Business and Creator accounts can publish through the API. A personal account is told how to switch (free, in Instagram settings).
- Publishing for users who are not app testers needs Meta **App Review** (advanced access). Until approved, add testers as app roles.

## How it works

- **Connect**: `/api/instagram/connect` → Instagram → `/api/instagram/callback` (checks `state`, 10 minutes). The short-lived token becomes long-lived (60 days) and is saved sealed in the user's MongoDB document (`IG_CONNECTION`).
- **Status**: the Profile badge makes a real profile call (at most every 15 minutes per user). Green only after it works.
- **Refresh**: every 6 hours the server refreshes tokens a day after their last refresh, when they expire within 15 days. A refused refresh marks the connection *reconnect*; publishing stops until the user reconnects.
- **Publish**: container (`REELS`, public `video_url`, caption, AI label when the video is altered or synthetic) → poll until `FINISHED` → `media_publish` → permalink. The video is served to Instagram at `/api/instagram/media` with a 30-minute signed link.
- **Idempotent**: a published video is never posted again. A container still processing is resumed.
- **Limits**: 100 API posts per account per rolling 24 hours (checked with `content_publishing_limit`). Reels 3 s to 15 min. 9:16 only: a 16:9 video is switched with **Make it 9:16** first.

## Troubleshooting

| Message | What to do |
|---|---|
| "is a personal account" | Switch to Creator or Business in Instagram, then Try again |
| "Reconnect Instagram" on the badge | Press Reconnect: Instagram refused the token or the permission was removed |
| "Instagram didn't accept the video" | Read the reason on the draft. Retry when the card offers it |
| "daily limit ... is reached" | Retry tomorrow, or wait for the rolling window |
| "Set PUBLIC_BASE_URL" | Set the site's public address; Instagram must reach it |

## Data

- Tokens: only sealed in the user's document. Never in a log, an answer or a URL.
- Disconnect removes the token here. Meta keeps its own grant until the user removes the app in Instagram.
- Events: see `docs/observability/events.md` (`Instagram*`, `PublishStarted/Succeeded/Failed`).

## App Review checklist (owner, not done by the code)

- Privacy policy URL and terms (the site's `#/privacy` and `#/terms`).
- Data deletion instructions or callback (today: Disconnect removes the token; account deletion is not built yet, see epic E29).
- Screencast: connect → approve → the Reel appears on the account.
- Use-case text for `instagram_business_content_publish` and `instagram_business_basic`.
