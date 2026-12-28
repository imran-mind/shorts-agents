// #22 (observability): business and pipeline events for New Relic, through one typed trackEvent(). No agent or
// package: events are buffered and posted as a JSON array to New Relic's Event API with `fetch`. Off unless
// NEW_RELIC_ACCOUNT_ID and NEW_RELIC_LICENSE_KEY are set (local development sends nothing). Never PII: an
// attribute not in the event's catalog entry is dropped, and user ids are the internal ids ("owner", "u-…").
//
// The endpoint and header follow New Relic's Event API as the owner must check it in their docs
// (docs/observability/README.md → "To verify"); NEW_RELIC_EVENTS_URL overrides the URL (EU accounts, changes).
import { costUser, recordCost } from "./aicost.ts";

type Attr = string | number | boolean;

/** Every event and the attributes it may carry (besides the common ones: userId, env, service, appVersion). */
export const CATALOG = {
  // Acquisition
  SignupCompleted: [],
  LoginSucceeded: ["newUser"],
  // Activation + core usage
  VideoGenerationStarted: ["runId", "firstVideo", "quotaUsed", "quotaLimit", "layout", "language", "template", "category", "writerProvider", "writerModel", "hasAngle", "reviewScript", "scheduled"],
  VideoStageCompleted: ["runId", "stage", "status", "durationMs", "costUsd", "provider", "model", "fallback"],
  VideoGenerationCompleted: ["runId", "durationMs", "costUsd", "layout", "language", "template", "category", "safety"],
  VideoGenerationFailed: ["runId", "stage", "error"],
  VideoCostRecorded: ["runId", "totalUsd", "researchUsd", "scriptUsd", "factcheckUsd", "safetyUsd", "videoUsd", "otherUsd", "calls"],
  VideoApproved: ["runId", "episode", "channel"],
  VideoPublished: ["episode", "mode", "layout"],
  // Instagram (epic #123, issue #131): the platform is "instagram"; error types are coded (never the message text).
  InstagramConnected: ["platform", "accountType"],
  InstagramDisconnected: ["platform"],
  InstagramTokenRefreshFailed: ["platform", "reason"],
  PublishStarted: ["platform", "episode"],
  PublishSucceeded: ["platform", "episode", "durationMs"],
  PublishFailed: ["platform", "episode", "errorType", "retryable", "durationMs"],
  ScriptReviewed: ["runId", "editedPct"],
  VoiceCloneCreated: ["provider", "language"],
  DailyQuotaExceeded: ["used", "limit", "source"],
  QuotaLimitChanged: ["targetUserId", "field", "from", "to"],
  // E37 (issue #84): the owner's per-user model overrides (provider:model ids, never emails)
  AdminModelOverrideSet: ["targetUserId", "field", "from", "to"],
  AdminModelOverrideCleared: ["targetUserId", "field", "from", "to"],
  // E38 (issue #89): a 3D Gadget Showcase's visuals
  Template3DRendered: ["runId", "tier", "durationMs", "costUsd", "fallbackUsed", "images"],
  TemplateSelected: ["template", "category", "scope"],
  // E33 (issue #45): retries and checkpoints
  WorkflowResumed: ["runId", "fromNode", "reusedNodes", "attempt", "mode", "legacy"],
  NodeRetried: ["runId", "node", "attempt", "auto"],
  NodeReused: ["runId", "node"],
  CheckpointMissing: ["runId", "node"],
  // E34 (issue #46): the manual-upload download pack
  VideoDownloaded: ["runId", "layout", "platform", "kind"],
  MetadataCopied: ["runId", "field", "platform"],
  DownloadAllZip: ["runId", "layout", "platform"],
  MetadataRegenerated: ["runId", "field", "platform", "costUsd"],
  // E41 S41.1 (issue #94): where a video's time goes: each step ("total"), its sub-steps and AI calls, and the video's total (step "all")
  StepTimed: ["runId", "step", "subStep", "durationMs", "provider", "model", "tokensIn", "tokensOut", "cachedTokens", "cacheHit", "ok"],
  // E61 (#264): the new app: a post that did not go out, a finished background job, a user at the daily AI limit
  PostFailed: ["platform", "action"],
  AppJobFinished: ["job", "ok", "durationMs"],
  AiLimitReached: ["limit"],
  // AI calls (metadata only: never prompts or outputs)
  LlmCall: ["provider", "model", "label", "durationMs", "costUsd", "ok", "fallback"],
} as const satisfies Record<string, readonly string[]>;

export type EventName = keyof typeof CATALOG;
export type EventAttrs<N extends EventName> = Partial<Record<(typeof CATALOG)[N][number] | "userId", Attr | null | undefined>>;

interface Config {
  url: string;
  key: string;
  env: string;
  service: string;
  appVersion?: string;
}

/** The sender's settings from the environment; null = off. */
export function eventsConfig(env: NodeJS.ProcessEnv): Config | null {
  const account = env.NEW_RELIC_ACCOUNT_ID?.trim();
  const key = (env.NEW_RELIC_LICENSE_KEY ?? env.NEW_RELIC_INSERT_KEY)?.trim();
  if (!account || !/^\d+$/.test(account) || !key || env.NEW_RELIC_ENABLED === "false") return null;
  const url = env.NEW_RELIC_EVENTS_URL?.trim() || `https://insights-collector.newrelic.com/v1/accounts/${account}/events`;
  if (!/^https:\/\//.test(url)) return null;
  return { url, key, env: env.NEW_RELIC_ENV?.trim() || (env.NODE_ENV === "production" ? "prod" : "dev"), service: env.NEW_RELIC_SERVICE?.trim() || "gosocial", appVersion: env.APP_VERSION?.trim() || undefined };
}

const MAX_STRING = 256;
const MAX_BUFFER = 1000;

/** The event as sent: its catalog's attributes only, strings cut, nulls dropped. Pure (tested). */
export function shape<N extends EventName>(name: N, attrs: EventAttrs<N>, base: { env: string; service: string; appVersion?: string; userId?: string }, at = Date.now()) {
  const allowed = new Set<string>([...CATALOG[name], "userId"]);
  const out: Record<string, Attr> = { eventType: name, timestamp: at, env: base.env, service: base.service };
  if (base.appVersion) out.appVersion = base.appVersion;
  if (base.userId) out.userId = base.userId;
  for (const [k, v] of Object.entries(attrs)) {
    if (!allowed.has(k) || v === null || v === undefined) continue;
    if (typeof v === "number" && !Number.isFinite(v)) continue;
    out[k] = typeof v === "string" ? v.slice(0, MAX_STRING) : v;
  }
  return out;
}

let buffer: Record<string, Attr>[] = [];
let cfg: Config | null | undefined;
let send: typeof fetch = (...a) => fetch(...a);
let warned = false;

/** Tests: a fake sender and environment. */
export function setEventSink(env: NodeJS.ProcessEnv, f?: typeof fetch) {
  cfg = eventsConfig(env);
  if (f) send = f;
  buffer = [];
}

/** Records one event (sent on the next flush). Never throws: observability must not break a video. */
export function trackEvent<N extends EventName>(name: N, attrs: EventAttrs<N> = {}): void {
  try {
    if (name === "LlmCall") recordCost(attrs as unknown as Parameters<typeof recordCost>[0]); // E60
    if (cfg === undefined) cfg = eventsConfig(process.env);
    if (!cfg) return;
    const userId = typeof attrs.userId === "string" ? attrs.userId : costUser() ?? process.env.SHORTS_USER_ID;
    buffer.push(shape(name, attrs, { env: cfg.env, service: cfg.service, appVersion: cfg.appVersion, userId }));
    if (buffer.length > MAX_BUFFER) buffer = buffer.slice(-MAX_BUFFER);
  } catch {
    /* never break the caller */
  }
}

/** Sends what's buffered. A CLI command awaits it before it exits; the API flushes every 15 s. */
export async function flushEvents(): Promise<void> {
  if (!cfg || !buffer.length) return;
  const batch = buffer;
  buffer = [];
  try {
    const r = await send(cfg.url, {
      method: "POST",
      headers: { "content-type": "application/json", "Api-Key": cfg.key },
      body: JSON.stringify(batch),
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok && !warned) {
      warned = true;
      console.error(`New Relic events: HTTP ${r.status} (check NEW_RELIC_ACCOUNT_ID, the key and NEW_RELIC_EVENTS_URL)`);
    }
  } catch (e) {
    if (!warned) {
      warned = true;
      console.error(`New Relic events not sent: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

/** The API process: flush on a timer (unref'd, so it never keeps a process alive). */
export function startEventTimer(everyMs = 15_000): () => void {
  const t = setInterval(() => void flushEvents(), everyMs);
  t.unref();
  return () => clearInterval(t);
}
