# Event catalog (#22)

All events come from the **backend** (the source of truth) through `trackEvent()` in `backend/src/lib/events.ts`. Every event carries `eventType`, `timestamp`, `env` (`prod` / `dev`, from `NEW_RELIC_ENV` or `NODE_ENV`), `service` (`NEW_RELIC_SERVICE`, default `gosocial`), `appVersion` (`APP_VERSION`, when set) and `userId`, the **internal** id (`owner`, `u-…`): never an email or a name. Any attribute that isn't listed below is dropped before sending, and strings are cut at 256 characters. Prompts, scripts, titles, topics, angles, emails and keys are never sent.

| Event | Sent from | Attributes |
|---|---|---|
| `SignupCompleted` | `lib/db.ts`: the first sign-in of a new email | — |
| `LoginSucceeded` | `api/server.ts`: `/api/auth/verify` | `newUser` (not set yet) |
| `VideoGenerationStarted` | `cli.ts`: a new run (Create, CLI or a scheduled day) | `runId`, `firstVideo`, `quotaUsed`, `quotaLimit`, `layout`, `language`, `template`, `category`, `writerProvider`, `writerModel`, `hasAngle`, `reviewScript`, `scheduled` |
| `VideoStageCompleted` | `pipeline.ts`: every step as it ends | `runId`, `stage`, `status` (`ok` / `failed` / `paused`), `durationMs`, `costUsd`, `provider`, `model`, `fallback` |
| `VideoGenerationFailed` | `pipeline.ts`: a step failed | `runId`, `stage`, `error` (first line, 200 characters) |
| `VideoGenerationCompleted` | `pipeline.ts`: once, when the cover step is done (the video is made) | `runId`, `durationMs` (sum of step times), `costUsd`, `layout`, `language`, `template`, `category`, `safety` |
| `VideoCostRecorded` | with `VideoGenerationCompleted` | `runId`, `totalUsd`, `researchUsd`, `scriptUsd`, `factcheckUsd`, `safetyUsd`, `videoUsd`, `otherUsd`, `calls` |
| `ScriptReviewed` | `/api/review` (E28) | `runId`, `editedPct` |
| `VideoApproved` | `/api/approve` | `runId`, `episode`, `channel` |
| `VideoPublished` | `agents/publish.ts` | `episode`, `mode` (`upload` / `pack`), `layout` |
| `InstagramConnected` | `api/server.ts`: Instagram Login finished | `platform`, `accountType` |
| `InstagramDisconnected` | `api/server.ts`: Disconnect | `platform` |
| `InstagramTokenRefreshFailed` | `lib/igconnect.ts`: a refresh or status check was refused or unreachable | `platform`, `reason` (`refused` / `unreachable`) |
| `PublishStarted` | `api/server.ts`: an Instagram publish starts | `platform`, `episode` |
| `PublishSucceeded` | `api/server.ts`: published to Instagram | `platform`, `episode`, `durationMs` |
| `PublishFailed` | `api/server.ts`: an Instagram publish failed | `platform`, `episode`, `errorType`, `retryable`, `durationMs` |
| `VoiceCloneCreated` | `/api/voice/clone` | `provider`, `language` |
| `DailyQuotaExceeded` | `/api/generate` refused by the daily quota, or a scheduled idea skipped (E24) | `used`, `limit`, `source` (`on_demand` / `scheduled`) |
| `QuotaLimitChanged` | Admin → Users (E24) | `field`, `from`, `to` (`targetUserId` when it is an id, never an email) |
| `AdminModelOverrideSet` / `AdminModelOverrideCleared` | Admin → Users → model overrides (E37) | `targetUserId`, `field` (`audio` / `llm`), `from`, `to` (`provider:model`) |
| `Template3DRendered` | the video step of a 3D Gadget Showcase (E38) | `runId`, `tier` (`2.5d`), `durationMs`, `costUsd`, `fallbackUsed`, `images` (count) |
| `TemplateSelected` | Video templates → Save (E26) | `template`, `category`, `scope` (`default`) |
| `StepTimed` | `pipeline.ts` (E41 S41.1): each step as it ends (`subStep` `total`), each of its timed sub-steps (voice, plan, music, sheet, render, frame check, still) and AI calls (`llm:<label>`), and once per video the total (`step` `all`) | `runId`, `step`, `subStep`, `durationMs`, `provider`, `model`, `tokensIn`, `tokensOut`, `cachedTokens`, `cacheHit`, `ok` |
| `PostFailed` | `lib/poster.ts`: a post did not go out to one platform (E61) | `platform`, `action` (`connect` / `edit` / `check` / `retry` / `late` / `limit`) |
| `AppJobFinished` | `lib/appjobs.ts`: a plan, story or drafts job ends | `job`, `ok`, `durationMs` |
| `AiLimitReached` | `api/server.ts`: a user at the daily AI limit | `limit` |
| `LlmCall` | `lib/llm.ts`: every AI call and every failed attempt | `provider`, `model`, `label` (the step's short label, e.g. "writing the script"), `durationMs`, `costUsd`, `ok`, `fallback` |
| `WorkflowResumed` | `/api/retry` (E33, issue #45) | `runId`, `fromNode`, `reusedNodes` (count), `attempt`, `mode` (`resume` / `from` / `restart`), `legacy` |
| `NodeRetried` | `pipeline.ts`: a retryable failure tried once more | `runId`, `node`, `attempt`, `auto` |
| `NodeReused` | `agents/video.ts`: the voice or scene plan reused on a retry | `runId`, `node` (`video.voice` / `video.plan`) |
| `CheckpointMissing` | `/api/retry`: a done step's file is missing or changed, so it runs again | `runId`, `node` |
| `VideoDownloaded` | `/api/download/file` (E34, issue #46) | `runId`, `layout`, `platform`, `kind` (`video` / `cover`) |
| `DownloadAllZip` | `/api/download/file` with the ZIP | `runId`, `layout`, `platform` |
| `MetadataCopied` | `/api/download/copied` | `runId`, `field`, `platform` |
| `MetadataRegenerated` | `/api/download/regenerate` | `runId`, `field`, `platform`, `costUsd` |

## Adding an event

1. Add its name and allowed attributes to `CATALOG` in `lib/events.ts` (no PII, no user content).
2. Call `trackEvent("Name", { … })` where it happens. It never throws, and it does nothing when New Relic is off.
3. Add a row here, and a widget or alert in `deploy/newrelic/` if it needs one.

Not sent yet: `LandingPageView` and `SignupStarted` (browser: they need the Browser agent), `AvatarCreated` (#14), `RecordingUploaded` (#16), and the subscription events (there is no billing yet).
