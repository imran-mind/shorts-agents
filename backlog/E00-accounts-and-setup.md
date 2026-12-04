# E0 · Accounts and setup [Owner]

[← Backlog](../backlog.md)

**Phase:** 0 · **Goal:** Everything outside the code is ready · **Milestone:** 3 Shorts posted by hand

### S0.1 [Owner] Channel profile and niche
Status: todo · Depends on: none
- [ ] Niche, one-line "what every video does", audience, channel name and @handle decided
- [ ] Brackets filled in `prod-vision.md` §2 (and later `config.json`)
- [ ] YouTube channel created on a personal Google account

### S0.2 [Owner] Three Shorts made by hand
Status: todo · Depends on: S0.1
- [ ] 3 Shorts scripted (with Claude's help), voiced, edited and posted manually
- [ ] Notes written: what took longest, what "good" looks like, which visuals worked

### S0.3 [Owner] Google Cloud project and API audit
Status: todo · Depends on: S0.1
- [ ] Project created; YouTube Data API v3 and YouTube Analytics API enabled
- [ ] API key created → `.env` `YT_API_KEY`
- [ ] OAuth consent screen (External, self as test user); OAuth client "Desktop app" → `YT_CLIENT_ID`, `YT_CLIENT_SECRET`
- [ ] **YouTube API audit form submitted** (https://support.google.com/youtube/contact/yt_api_form)

### S0.4 [Owner] Telegram bot
Status: todo · Depends on: none
- [ ] Bot created with @BotFather → `TELEGRAM_BOT_TOKEN`
- [ ] Sent the bot a message (chat ID is read in S5.4)

### S0.5 [Owner] Machine and tools
Status: todo · Depends on: none
- [ ] Personal machine (not a company laptop); Node 22, Python 3.11+, Git installed
- [ ] Claude Code installed and signed in; `claude -p "hi"` works
- [ ] `espeak-ng` installed (`brew install espeak-ng`)
- [ ] Google Drive for desktop installed; `archive/` folder location chosen inside it

### S0.6 [Owner] Music library
Status: todo · Depends on: none
- [ ] 3–5 royalty-free tracks per mood (curious, upbeat, calm, tense) downloaded into `video/public/music/<mood>/`
- [ ] License of each source noted in `video/public/music/LICENSES.md`
