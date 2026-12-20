# Plan: Landing page hero background video (issue #110)

Status: **plan only. Waiting for the owner's OK before building.** (The issue asks for Plan Mode first.)

## Source video

- Uploaded file: `Lets-Go-Social-Cinematic.mp4` (not `hero-video-original.mp4` as the issue names).
- 30.0 s, 1920×1080, H.264 + AAC, 87.7 MB.
- Owner to confirm: rename it to `public/media/source/hero-video-original.mp4`, or say the name is fine.

## Test encodes (first 30 s, no audio, `+faststart`)

| Version | Settings | Size | Target | Result |
|---|---|---|---|---|
| Desktop 1920×1080 H.264 | CRF 28, slow | 3.51 MB | ≤ 3–5 MB | OK |
| Mobile 720×1280 center crop H.264 | CRF 30, slow | 1.31 MB | ≤ 1.5–2 MB | OK |

Optional WebM (VP9) is not tested yet. Poster (WebP) is not made yet.

## Files I expect to change

- `frontend/src/pages/landing/hero/Hero.tsx`: video element, poster, play/pause, unmute, fallbacks.
- `frontend/src/pages/landing/hero/Storyline.tsx`: replaced by the video, or kept lower on the page (owner to choose).
- `frontend/src/pages/landing/landing.css` / `hero` styles: cover fit, dark gradient overlay (WCAG AA), button placement.
- `frontend/src/pages/landing/content.ts`: caption copy, if burned-in captions are added (owner approves the text).
- `frontend/public/media/`: poster + compressed MP4/WebM files (versioned names).
- `frontend/e2e/`: landing test for autoplay attributes, reduced motion, data saver.
- Hosting: long `Cache-Control` for media in `deploy/Caddyfile` (or Cloud Storage if preferred).

Video files are MP4/JPG and are git-ignored per repo rules; the build step must decide where they live (repo vs Cloud Storage). This needs the owner's answer.

## Open questions for the owner

1. Source file name (above).
2. Does the video's narration carry key points? If yes, burned-in captions are needed. Caption text needs approval.
3. Keep the code-based storyline lower on the page, or replace it? (Plan suggests: replace in the hero, keep a light version lower down.)
4. Media hosting: committed to the repo, or the Cloud Storage bucket?
5. Add WebM versions now, or MP4 only first?

## Build order (after OK)

1. Compress and export desktop, mobile, WebM, poster; report sizes.
2. Hero markup and CSS with the fallbacks.
3. Pause/play, unmute, reduced motion, data saver, visibility pause.
4. Tests (`npm run typecheck`, `npm test`, `npm run e2e`).
5. Lighthouse mobile before and after on `/`.

## Hosting (2026-12-21)

- The MP4s live in `gs://<BLOB_BUCKET>/hero-media/` (private). The deploy copies them into the site, so they are served from `/hero-media/` on our own domain and the CSP (`media-src 'self'`) stays as it is. `VITE_HERO_MEDIA_BASE` is not needed.
- The bucket's 30-day delete rule covers only `users/`; website files are kept.
- The deploy account may read only `hero-media/` (granted by `deploy/setup-gcp.sh`). Without the videos the deploy still passes and the hero shows its poster.
- To change a video: upload it under the same name, then re-run Deploy.
