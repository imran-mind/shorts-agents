# E34 · Download pack: the video + YouTube/Instagram text for manual uploads (issue #46)

[← Backlog](../backlog.md)

**Phase:** 31 · **Goal:** a creator downloads everything to upload by hand from a finished video: the MP4, the thumbnail and ready-to-paste text for YouTube and Instagram · **Milestone:** an English and a Hindi video each download as a ZIP whose metadata.txt shows the text correctly, and another user can't download them

**Codebase findings.** Renders are `video/out/<eNN>-<slug>.mp4` (or a `gs://` copy in Cloud Storage, E15), covers `run.meta.cover`; the cover step already writes the title, description, hashtags and tags (`run.meta`, checked by `checkMeta`), and the safety step decides disclosure (`run.safety.disclosure`). `/media` streams a user's own files (Range, Cloud Storage passthrough). There was no download with a file name, no Instagram text and no per-platform limits.

**Limits** (checked 2026-12-11): YouTube title ≤ 100 characters, description ≤ 5,000 bytes (Devanagari is 3 bytes a letter), no `<` `>`, tags ≤ 500 characters together (support.google.com/youtube/answer/57404 and the Data API's videos resource). Instagram caption ≤ 2,200 characters; hashtags: at most 5 per post and Reel since December 2025 (older guides still say 30: 5 is enforced, the safe side).

### S34.1 Download on finished videos
Status: done (2026-12-11)
- [x] Completed videos (Your videos and the draft cards) show **Download** (icon + label); videos still being made or failed don't.
- [x] It opens **Download & Publish Manually**: a modal on desktop, a bottom sheet on phones, with YouTube · Instagram tabs. For every user, connected to YouTube or not. `sections.downloadPack` turns it off (routes 404).

### S34.2 The video file
Status: done (2026-12-11) · Depends on: S34.1
- [x] The rendered MP4 in its layout at full quality, with its resolution, length and size shown first.
- [x] Named `<title-slug>_<9x16|16x9>.mp4` (letters, digits, hyphens, underscores; a Hindi title falls back to `video_<date>`); the thumbnail as its own button.
- [x] Links work for 10 minutes and only for the signed-in user they were made for (HMAC-signed; tested with two users); the file streams from disk or Cloud Storage, never through memory, with Range (resumable).
- [ ] Picking between two layouts: a video has one render; "Make it 16:9" replaces it (S22.7), so there is never two to pick from yet.

### S34.3 Platform-ready text
Status: done (2026-12-11) · Depends on: S34.1
- [x] YouTube: title, description with the hashtags at the end, tags. Instagram: caption (hook, a line on what you learn, a call to action in the video's language) and up to 5 hashtags (never #shorts).
- [x] Live counters for every limit; an edit over a limit can't be saved (and the server refuses it).
- [x] From the video's own metadata when it has it (no AI call); otherwise written once on first open with the default text model (`config.models.text`, the cheap one in features.yml) and saved; in the video's language (Devanagari for Hindi), no clickbait or keyword stuffing.
- [x] Every field is editable and saved to the video; **Regenerate** per field (cheap model, its cost on the video as "download").

### S34.4 Copy and download all
Status: done (2026-12-11) · Depends on: S34.3
- [x] Copy beside each field with "Copied ✓"; tags comma-separated, hashtags space-separated with #.
- [x] **Download all (ZIP)**: the MP4, the thumbnail, `metadata.txt` (UTF-8 with a BOM, YouTube and Instagram sections) and `metadata.json`, streamed (stored entries, no whole file in memory).
- [x] Phones with the share sheet (Web Share with files) get **Share…** to save to the gallery or send to Instagram/YouTube; others download normally.

### S34.5 Upload guidance and AI disclosure
Status: done (2026-12-11) · Depends on: S34.3
- [x] "How to upload manually" for YouTube and Instagram (collapsible).
- [x] When the safety step says disclosure applies (AI voice, cloned voice, realistic visuals): "When uploading to YouTube, select 'Yes' for altered or synthetic content." in the panel and at the top of metadata.txt.
- [x] The recommended frame per platform; "Connect YouTube to publish in one click" for users who haven't connected (when the YouTube card is on).

### S34.6 Tracking and rules
Status: done (2026-12-11) · Depends on: S34.2
- [x] A "Downloaded" badge after the first download.
- [x] Downloads and copies never count toward the daily video quota.
- [x] Events: `VideoDownloaded`, `MetadataCopied`, `DownloadAllZip`, `MetadataRegenerated`.
- [x] Per-user limits: 30 links and 10 rewrites per 10 minutes.
