# E45 · Foundations of the new app

[← Backlog](../backlog.md)

**Phase:** 33 · **Goal:** one app in place of the two workspaces: one menu, one kind of post, one set of rules · **Milestone:** the new shell and its data are in place behind `sections.unifiedApp`
Source: GitHub epic imran-mind/shorts-agents#154 (build order: #153).

### S45.1 New app shell with the 6 item menu (#155)
Status: todo (built, waits for the owner: PR #269) · Acceptance criteria: the issue

### S45.2 Shared screen parts: buttons, choices, dialogs, messages with Undo (#156)
Status: todo · Acceptance criteria: the issue

### S45.3 One data model for ideas and posts (#157)
Status: todo · Acceptance criteria: the issue

### S45.4 Step bar and every step saved as a draft (#158)
Status: todo · Acceptance criteria: the issue

### S45.5 User settings and their defaults (#159)
Status: todo · Acceptance criteria: the issue

### S45.6 One rule book for what each platform accepts (#160)
Status: todo · Acceptance criteria: the issue

### S45.7 Decide what happens to every old feature (#267)
Status: todo · Acceptance criteria: the issue

## S45.7: what happens to every old feature (waits for Imran)

Who uses each feature is not known here: no production data was read. Answer column: keep, later or stop.

| Old feature (page ids / section flags) | Recommendation | Where / story | Imran |
|---|---|---|---|
| Owner Users page (`admin`) | Keep | Owner page, S60 (#257, #258) | |
| Download pack (`downloadPack`) | Keep | Post by hand, S52.7 (#209) | |
| Video templates (`template` settings, `videoSettings`) | Keep | Settings → Video, S58.4 (#244) | |
| LinkedIn post types and rhythm (`li-rhythm`, `li-profile`, `li-setup`) | Replace with the posting plan | S56 (#234), S58.1 (#241) | |
| LinkedIn pages (`li-calendar`, `li-drafts`, `li-review`, `li-post`, `li-handoff`, `linkedin`) and workspace picker (`home`) | Replace | Posts and Calendar, E55, E56; old data S61.4 (#263) | |
| Today's studio pages (`create`, `runs`, `drafts`) | Replace | E47–E51 | |
| Analytics (`analytics`) | Replace | Results, E57 | |
| Profile settings (`profile`, `channelProfile`, `posting`, `videoSettings`, `audioSettings`, `cloneVoice`, `voicePicker`, `voiceSamples`, `editingStyle`) | Keep | Settings, E58 | |
| Connections (`youtubeStatusBadge`, `youtubeConnection`, `instagramConnection`) | Keep | Accounts, E52 | |
| Paste my own script | Keep ("Write it myself") | S51 (#201) | |
| AI faceless story template (AI pictures) | Keep | Settings → Video (#244) | |
| Daily video limit | Replace with monthly numbers | S47.5 (#171), E59 | |
| Video ideas by date, automatic days (`ideas`, `runMode`) | Replace with the posting plan | S56 (#234) | |
| Live workflow and logs (`runs`) | Stop for users, keep for the owner | none yet | |
| Recording Studio (`studio`, `recordingStudio`) | Later | new issue if kept | |
| 3D gadget template | Later | new issue if kept | |
| Telegram approval (`telegramBot`) | Stop (email alerts instead) | S58.8 (#248) | |
| Your angle | Later: put it in the idea box | E47 | |
| Monetization guide, channel health (`guide`) | Later | new issue if kept | |
| Own keys on Set up (`setup`, `setupPage`, `apiKeys`, `aiWriter`) | Stop for customers, keep for the owner | S60 | |
| LinkedIn polls | Stop | none | |
