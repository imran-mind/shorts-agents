// The JSON API: node:http on 127.0.0.1 only. Local state, media files, writes, and CLI jobs. The UI is ../frontend.
import { CAPTION_STYLE_IDS, EDIT_STYLE_IDS } from "../lib/editing.ts";
import { checkOwnScript, cleanScriptText, detectLanguage, lengthProblem, OWN_SCRIPT_MAX_CHARS, ownScriptInputSchema, VIDEO_THEMES } from "../lib/ownscript.ts";
import { trackEvent } from "../lib/events.ts";
import { parseWriter } from "../lib/args.ts";
import { makingOf, STEP_LABEL, videoCounts, videoList } from "./videos.ts";
import { applyRetry, badFiles, checkpointsOf, resumePlan, type ResumePlan } from "../lib/checkpoint.ts";
import type { RetryMode, RetryPreview } from "./types.ts";
import { DEFAULT_OPENAI_MODEL, platformMetaSchema, type RunData } from "../lib/schemas.ts";
import {
  attachment, fileNameFor, fitMeta, FIELDS, fromDraft, LIMITS as PACK_LIMITS, LINK_TTL_MS, metaLanguage, metadataJson, metadataText, parseEdit, readLink, signLink,
  withField, writeZip, type DownloadKind, type MetaField, type PlatformMeta, type ZipEntry,
  instagramCaption,
} from "../lib/downloadpack.ts";
import { createPrompts } from "../lib/prompts.ts";
import { disclosureOfRun } from "../lib/safety.ts";
import { shown } from "../lib/scriptCheck.ts";
import { settingsOf } from "../lib/settings.ts";
import { snapshotOf } from "../lib/templates.ts";
import type { DownloadInfo } from "./types.ts";
import type { GadgetImageResult } from "./types.ts";
import { isEditStyleId } from "../lib/editing.ts";
import { isLayoutId, LAYOUT_IDS, LAYOUTS, type LayoutId } from "../lib/layouts.ts";
import { projectName, RECORDING_LANGUAGES, RECORDING_TYPES, recordingLimits } from "../lib/recording.ts";
import { templateProblem, templatesList } from "../lib/templates.ts";
import { channelHealth, editedPct, rescore, safetyView, type SavedSafety } from "../lib/safety.ts";
import { reviewOf } from "../agents/review.ts";
import { relayoutProblem } from "../agents/relayout.ts";
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, readSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { ask as realAsk, needKey } from "../lib/llm.ts";
import { approveLocally, rejectLocally, runForEpisode } from "../tick.ts";
import { addIdeas, deleteIdea, editIdea } from "../lib/ideas.ts";
import { autorunLog, liveLock } from "../autorun.ts";

const LOG_CHUNK = 65_536;

/** Bytes of a log from `since` (at most the last 64 KB). A log that got shorter (a new job) starts again from 0. */
export function readLogFrom(file: string, since: number): { text: string; next: number; reset: boolean } {
  const size = existsSync(file) ? statSync(file).size : 0;
  const reset = since > size;
  const from = Math.max(reset ? 0 : since, size - LOG_CHUNK, 0);
  if (from >= size) return { text: "", next: size, reset };
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(size - from);
    readSync(fd, buf, 0, buf.length, from);
    return { text: buf.toString("utf8"), next: size, reset: reset || from > since };
  } finally {
    closeSync(fd);
  }
}
import { applyProfile, applySchedule, applySettings, disabledChoice, profileInputSchema, RETIRED_SETTINGS, scheduleInputSchema, settingsInputSchema, VOICES, type SettingsInput } from "../lib/settings.ts";
import { GADGET_TEMPLATE, IMAGE_TYPES, MAX_IMAGE_BYTES, featuredProblem, featuredSpecSchema, gadgetInputSchema, gadgetOf } from "../lib/gadget.ts";
import { OVERRIDE_FIELDS, modelLabel, overrideOptions, overrideValid, resolveUserModels, type EffectiveModel, type OverrideField } from "../lib/overrides.ts";
import { allowed as featureOn, cloneLanguagesOn, cloneProvidersOn, features, pick, publicFeatures, resolve as resolveChoices, sectionVisible, syncSaved } from "../lib/features.ts";
import type { SectionId } from "./types.ts";
import type { Store } from "../lib/store.ts";
import { dashboardState, SECRET_NAMES, timeLeftOf } from "./state.ts";
import { isStoryJob, runOfStory, videoNow } from "../lib/appvideo.ts";
import { killTree } from "../lib/killtree.ts";
import { draftsMonth, draftsOf } from "./drafts.ts";
import { localDate } from "../lib/store.ts";
import { AuthError, sessionCookie, setCookie, type Auth } from "../lib/auth.ts";
import { busyJobs, type Users } from "../lib/users.ts";
import { LIMITS, createLimiter } from "../lib/ratelimit.ts";
import { maskEmail, publicError, secLog } from "../lib/seclog.ts";
import { audited, limitFor, quotaExceeded, startOf, usageOf, validTimezone, type Quota } from "../lib/quota.ts";
import type { AdminUser, AdminUsers, RecordingLimits } from "./types.ts";
import { overQuota, quotaLimit, unitsUsed, UPLOAD_UNITS } from "../lib/youtube.ts";
import { checkSecret, hasSharedYouTube, USER_SECRET_NAMES, type UserSecretName } from "../lib/secrets.ts";
import { checkYouTube, hasToken, loadToken, type YouTubeStatus } from "../lib/oauth.ts";
import { blobAllowed, blobFromEnv, isGs } from "../lib/blob.ts";
import { removeRunFiles } from "../lib/videofiles.ts";
import { Readable } from "node:stream";
import { createConnect, forgetYouTube, type Connect, type MyChannel } from "../lib/ytconnect.ts";
import { createInstagramConnect, disconnectInstagram, igStatus, refreshIfDue, type InstagramConnect, type IgStatusView } from "../lib/igconnect.ts";
import { InstagramError, SWITCH_STEPS } from "../lib/instagram.ts";
import { createSocialConnect, socialState, type Social } from "../lib/social.ts";
import { detachPlatform, onlyFor } from "../lib/detach.ts";
import type { Stored } from "../lib/posts.ts";
import { backCookie, backWith, readBack, safeBack } from "../lib/backpath.ts";
import { publishReel, withPublishLock, type IgPublishState } from "../lib/instagramPublish.ts";
import { reelProblem } from "../lib/instagramFormat.ts";
import { CLONE_LANGUAGE_CODES, cloneFor, cloneLanguage, clonesByLanguage, isCloneLanguage } from "../lib/clonescripts.ts";
import { CLONE, CLONE_KEYS, CLONE_MAX_BYTES, CLONE_MAX_SECONDS, CLONE_MIN_SECONDS, isCloneProvider, isSarvamVoice, SARVAM_DEFAULT } from "../lib/voices.ts";
import { cloneVoice, deleteVoice } from "../lib/voiceclone.ts";
import { previewVoice } from "../lib/voicepreview.ts";
import { readWav } from "../lib/wav.ts";
import { trackedLinkedIn, type LinkedInStore } from "../lib/linkedin.ts";
import { linkedinRoutes } from "./linkedin.ts";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { transcribe } from "../lib/transcribe.ts";
import { claim, limitsFrom, monthOf, release } from "../lib/usage.ts";
import { newPost, postCreateSchema, PostRefused } from "../lib/posts.ts";
import type { AppAccount, AppPost, IdeaSet, VideoNotice } from "./types.ts";
import { createJobs } from "../lib/appjobs.ts";
import { card, cardsOf, drawCard, type DrawCard } from "../lib/cards.ts";
import { readMedia } from "../lib/postmedia.ts";
import { postsRoutes } from "./posts.ts";
import type { GetPage } from "../lib/sources.ts";
import { createGoogleSignIn, GOOGLE_COOKIE } from "../lib/googlesignin.ts";
import { rules } from "../lib/platformrules.ts";
import { videoDefaults } from "../lib/videodefaults.ts";
import { withCost } from "../lib/aicost.ts";
import { modelsOff, ownerAi, setModel, setPostingStop, STOPS } from "../lib/ownerai.ts";
import { planOf } from "../lib/plan.ts";
import { rezone } from "../lib/rezone.ts";
import { appModels } from "../lib/appmodels.ts";
import { appSettings, appSettingsInputSchema, POST_LANGUAGES, settingsView } from "../lib/appsettings.ts";
import { filePosts, type PostStore } from "../lib/posts.ts";
import { drawFor, type Draw } from "../lib/liImage.ts";

export const PORT = 4788;
export const COMMANDS = ["plan", "run", "tick", "login", "telegram-id", "check-keys"] as const;
export type Command = (typeof COMMANDS)[number];

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".wav": "audio/wav",
};

/** True when `file` is inside one of `roots` (after resolving symlinks). */
export function insideRoots(file: string, roots: string[]): boolean {
  let real: string;
  try {
    real = realpathSync(file);
  } catch {
    return false;
  }
  return roots.some((root) => {
    let r: string;
    try {
      r = realpathSync(root);
    } catch {
      return false;
    }
    const rel = relative(r, real);
    return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
  });
}

/** "bytes=START-END" → the byte range to send, or null for a bad range. */
export function parseRange(header: string, size: number): { start: number; end: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return null;
  let start: number;
  let end: number;
  if (!m[1]) {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  return start <= end && start < size ? { start, end } : null;
}

/**
 * Requests must come from this page: the Host must be this server (stops DNS rebinding), and a POST must
 * carry our header and, when the browser sends one, our Origin (stops other sites from starting runs).
 */
export function allowed(req: Pick<IncomingMessage, "method" | "headers">, port: number, extraOrigins: string[] = []): boolean {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!hosts.includes(String(req.headers.host ?? ""))) return false;
  if (req.method === "GET" || req.method === "HEAD") return true;
  if (req.headers["x-shorts-dashboard"] !== "1") return false;
  const origin = req.headers.origin;
  return origin === undefined || hosts.some((h) => origin === `http://${h}`) || extraOrigins.includes(origin);
}

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/** A request from a browser on this computer, not through the tunnel (which adds proxy headers and its https Origin). */
/** The frontends that may call the API: the local React dashboard (127.0.0.1/localhost:4789) unless DASHBOARD_ORIGINS
 * lists others (comma-separated; http only for loopback hosts, else https). */
export function frontendOrigins(env: NodeJS.ProcessEnv): string[] {
  const listed = (env.DASHBOARD_ORIGINS ?? "").split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean);
  const list = listed.length ? listed : ["http://127.0.0.1:4789", "http://localhost:4789"];
  return list.filter((o) => /^https:\/\/[^/]+$/.test(o) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o));
}

/** CORS headers for a request from another allowed origin (a frontend hosted apart from the API); none otherwise. */
export function corsHeaders(origin: string | undefined, allowedOrigins: string[]): Record<string, string> {
  if (!origin || !allowedOrigins.includes(origin)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST",
    "access-control-allow-headers": "content-type, x-shorts-dashboard",
    "access-control-max-age": "600",
    vary: "origin",
  };
}

export function isLocal(req: Pick<IncomingMessage, "headers"> & { socket: { remoteAddress?: string | undefined } }, port: number, localFrontends: string[] = []): boolean {
  if (!LOOPBACK.has(req.socket.remoteAddress ?? "")) return false;
  const h = req.headers;
  if (h["cf-connecting-ip"] || h["cf-ray"] || h["x-forwarded-for"] || h["forwarded"]) return false;
  const origin = h.origin;
  return origin === undefined || origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}` || (localFrontends.includes(origin) && origin.startsWith("http://"));
}

export interface ServerDeps {
  store: Store;
  root: string;
  env: NodeJS.ProcessEnv;
  now?: () => Date;
  /** E49: draws a draft's picture (replaced in tests). */
  drawCard?: DrawCard;
  /** E47: fetches a source link's page (replaced in tests). */
  getPage?: GetPage;
  /** Tests: the state to give a platform. */
  accountStates?: () => Partial<Record<AppAccount["platform"], AppAccount["state"]>>;
  /** Claude, for Rewrite (replaced in tests). */
  ask?: typeof realAsk;
  /** Starts `npx tsx src/cli.ts <args>` in the background with this environment (replaced in tests). */
  spawnCli?: (args: string[], log: string, env: NodeJS.ProcessEnv) => ChildProcess;
  /** Login with an email code (E13). When set, every route but /api/auth/* needs a session; unset = login off. */
  auth?: Auth;
  /** Several users (E14): each signed-in email gets their own store, data folder and keys. Unset = one user. */
  users?: Users;
  /** Connect YouTube from the browser (replaced in tests). */
  connect?: Connect;
  /** Set false in tests to skip the 6-hour Instagram token refresh. */
  instagramRefresh?: boolean;
  /** Connect Instagram (#124), replaced in tests. */
  igConnect?: InstagramConnect;
  /** E15: fetch for Cloud Storage (tests pass a fake); default the global fetch. */
  fetch?: typeof fetch;
  /** E36: each user's LinkedIn profile and posts (MongoDB). Unset = the LinkedIn workspace is off. */
  linkedin?: LinkedInStore;
  /** E45: the new app's ideas and posts (MongoDB). Unset = a JSON file in the user's data folder. */
  posts?: PostStore;
  /** S36.11: the LinkedIn picture drawer (tests pass a fake); default: Gemini with the user's or the site's key. */
  draw?: (env: NodeJS.ProcessEnv) => Draw | null;
}

/** Who a request is for: their store (profile, settings, runs) and the environment their jobs run with. */
interface Ctx {
  userId: string;
  owner: boolean;
  email: string | null;
  store: Store;
  env: NodeJS.ProcessEnv;
  /** The keys this user saved themselves (E14/S14.9): only these are ever shown to a user who isn't the owner. */
  own: string[];
}

interface Job {
  cmd: string;
  pid?: number;
  started: string;
  log: string;
  topic?: string;
  args: string[];
  child: ChildProcess;
}
/** A started job (log), or with `queued` its place in the line for the server (E17); or why it can't start. */
type Started = { ok: true; log: string; queued?: number } | { ok: false; running: string; error: string };
/** A video waiting for the server (E17): started in order when one finishes. */
type Waiting = { c: Ctx; cmd: string; args: string[]; topic?: string; since: string };

/** Commands that make a video: one at a time across all users (JOBS_PARALLEL raises it). */
const HEAVY = new Set(["plan", "run", "relayout", "record"]); // relayout (S22.7) renders a whole video

/** The profile from the user's YouTube channel (Connect YouTube). Their own words (niche, audience) stay. */
/**
 * E19: on the site's shared YouTube app, a new video needs room for its upload in the user's share today
 * (else it would be made only to fail at upload). Null when there's room, or the user isn't on the shared app.
 */
export function uploadRoom(c: { env: NodeJS.ProcessEnv; store: { dataDir: string; today: () => string } }): string | null {
  const limit = quotaLimit(c.env, "write");
  const used = unitsUsed(c.store.dataDir, c.store.today());
  return used + UPLOAD_UNITS > limit ? overQuota(used, limit, "an upload", UPLOAD_UNITS) : null;
}

export function applyChannel(raw: Record<string, unknown>, ch: MyChannel): void {
  raw.channel = ch.title;
  if (ch.handle) raw.handle = ch.handle;
  raw.channelId = ch.id;
  if (ch.avatar) raw.avatar = ch.avatar;
  else delete raw.avatar;
  if (!String(raw.description ?? "").trim()) raw.description = ch.description.slice(0, 2000);
}

/** The episode id a media file belongs to ("e09-ai-tokens.mp4", "e09.jpg" → "e09"), or null. */
export const episodeOfFile = (file: string) => /^(e\d+)(?!\d)/.exec(basename(file))?.[1] ?? null;

/** 1 → "1st", 2 → "2nd", 11 → "11th". */
export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
}

/**
 * The client's address for the per-IP limits (#24). A request from a proxy on this machine (Caddy on the VM, Vite,
 * a tunnel) gets the last X-Forwarded-For entry, the one that proxy added (Caddy replaces any the client sent), or
 * Cloudflare's header when TRUST_CF_CONNECTING_IP=1 (a Cloudflare tunnel). Anyone else is their socket address: a
 * header from the internet is never trusted, and the proxy's own 127.0.0.1 is never everyone's address.
 */
export function clientIp(req: Pick<IncomingMessage, "headers"> & { socket: { remoteAddress?: string | undefined } }, trustCf = false): string {
  const sock = req.socket.remoteAddress ?? "";
  if (LOOPBACK.has(sock)) {
    const cf = req.headers["cf-connecting-ip"];
    if (trustCf && typeof cf === "string" && cf.trim()) return cf.trim().slice(0, 64);
    const xff = req.headers["x-forwarded-for"];
    const last = (Array.isArray(xff) ? xff.join(",") : (xff ?? "")).split(",").map((s) => s.trim()).filter(Boolean).at(-1);
    if (last && /^[0-9a-fA-F:.]{2,64}$/.test(last)) return last;
  }
  return sock || "unknown";
}

/** A small JSON body (at most 64 KB); {} when empty. */
function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((done, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > 65_536) {
        fail(new Error("request body too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text) return done({});
      try {
        const v: unknown = JSON.parse(text);
        done(v && typeof v === "object" ? (v as Record<string, unknown>) : {});
      } catch {
        fail(new Error("the request body isn't JSON"));
      }
    });
    req.on("error", fail);
  });
}

/**
 * E32 (issue #16): a Recording Studio upload, streamed straight to `file` (never held in memory), at most `max` bytes.
 * A half-written file is removed by the caller on failure.
 */
function saveUpload(req: IncomingMessage, file: string, max: number): Promise<number> {
  return new Promise((done, fail) => {
    if (Number(req.headers["content-length"] ?? 0) > max) return fail(Object.assign(new Error(`The file is too big: the limit is ${Math.round(max / 1e6)} MB`), { status: 413 }));
    mkdirSync(dirname(file), { recursive: true });
    const out = createWriteStream(file, { flags: "wx" });
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        req.unpipe(out);
        out.destroy();
        req.destroy();
        fail(Object.assign(new Error(`The file is too big: the limit is ${Math.round(max / 1e6)} MB`), { status: 413 }));
      }
    });
    req.pipe(out);
    out.on("finish", () => (size > 0 ? done(size) : fail(new Error("The upload was empty"))));
    out.on("error", fail);
    req.on("error", fail);
    req.on("aborted", () => fail(new Error("The upload was cancelled")));
  });
}

/** E32: uploads that never became a video (the job failed to start, the tab closed) are removed after a day. */
function sweepIncoming(dataDir: string, nowMs: number): void {
  const dir = join(dataDir, "recordings", "incoming");
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (nowMs - statSync(p).mtimeMs > 24 * 3600_000) rmSync(p, { recursive: true, force: true });
  }
}

/** E18: a recording for voice cloning: the raw body (audio/wav), at most `max` bytes, kept in memory only. */
/** E38: a raw body up to `max` bytes. */
function readBytes(req: IncomingMessage, max: number): Promise<Uint8Array> {
  return new Promise((done, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        fail(new Error("Keep each image under 8 MB"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => done(new Uint8Array(Buffer.concat(chunks))));
    req.on("error", fail);
  });
}

/** E38: an image's first bytes match its type (PNG, JPEG, WebP). */
export function imageMagic(b: Uint8Array, ext: "png" | "jpg" | "webp"): boolean {
  const s = (i: number, n: number) => Buffer.from(b.subarray(i, i + n)).toString("latin1");
  if (ext === "png") return s(0, 8) === "\x89PNG\r\n\x1a\n";
  if (ext === "jpg") return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  return s(0, 4) === "RIFF" && s(8, 4) === "WEBP";
}

function readAudio(req: IncomingMessage, max: number): Promise<Uint8Array> {
  return new Promise((done, fail) => {
    const type = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
    if (type !== "audio/wav" && type !== "audio/x-wav") return fail(new Error("Send the recording as audio/wav"));
    if (Number(req.headers["content-length"] ?? 0) > max) return fail(new Error("The recording is too big: keep it under 2 minutes"));
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        fail(new Error("The recording is too big: keep it under 2 minutes"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => done(new Uint8Array(Buffer.concat(chunks))));
    req.on("error", fail);
  });
}

const json = (res: ServerResponse, status: number, body: unknown) => {
  // #24: an unexpected failure never shows a file path or stack line to the client in production; the log keeps it.
  if (status === 500 && process.env.NODE_ENV === "production" && body && typeof (body as { error?: unknown }).error === "string") {
    const error = (body as { error: string }).error;
    secLog("error", { message: error });
    body = { ...(body as object), error: publicError(error) };
  }
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

/** #24: on every API answer (the web server adds the page's CSP; these cover a direct or proxied API call). */
const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-site",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
};

/** The most recently written log in data/logs, when nothing is running and nothing ran since the dashboard started. */
function latestLog(dir: string): { file: string; live: false; title: string; started: string } | null {
  if (!existsSync(dir)) return null;
  const logs = readdirSync(dir)
    .filter((f) => f.endsWith(".log"))
    .map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  const top = logs[0];
  return top ? { file: join(dir, top.f), live: false, title: `last: ${top.f.replace(/\.log$/, "").replace(/^dashboard-/, "")}`, started: new Date(top.t).toISOString() } : null;
}

/**
 * E21: the settings section a request belongs to, when the whole route is that section's (a hidden section's routes
 * answer 404). Routes whose body decides (keys, profile, settings) are checked in their handlers.
 */
export function routeSection(method: string | undefined, pathname: string, params: URLSearchParams): SectionId | null {
  if (pathname === "/api/secret") return "apiKeys";
  if (pathname === "/api/cmd" && method === "POST") return params.get("c") === "check-keys" ? "apiKeys" : params.get("c") === "telegram-id" ? "telegramBot" : null;
  if (pathname === "/api/voice/clone" || pathname === "/api/voice/remove") return "cloneVoice";
  if (pathname === "/api/voice/preview") return "voiceSamples";
  if (pathname === "/api/schedule") return "runMode";
  if (pathname.startsWith("/api/recording/")) return "recordingStudio"; // E32
  if (pathname.startsWith("/api/download/")) return "downloadPack"; // E34
  if (pathname.startsWith("/api/linkedin/")) return "linkedin"; // E36
  if (pathname.startsWith("/api/app/")) return "unifiedApp"; // E45
  if (pathname.startsWith("/api/instagram/")) return "instagramConnection"; // #124
  if (pathname === "/api/ideas" && method === "POST") return "ideas";
  return null;
}

/** E21: the section a saved key belongs to (Telegram, the user's own Google app, or an API key). */
export const keySection = (name: string): SectionId => (name.startsWith("TELEGRAM_") ? "telegramBot" : name.startsWith("YT_") ? "youtubeConnection" : "apiKeys");

/** E21: the section each settings field belongs to. */
export function settingsSections(input: SettingsInput): SectionId[] {
  const out = new Set<SectionId>();
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined) continue;
    if (["language", "targetSeconds", "layout", "category", "template", "reviewScript"].includes(k)) out.add("videoSettings");
    else if (["provider", "claudeModel", "openaiModel", "geminiModel"].includes(k)) out.add("aiWriter");
    else {
      out.add("audioSettings");
      // Issue #104: the voice provider, model and provider voices are hidden with the voice picker.
      if (["engine", "fishModel", "voice", "hinglishVoice", "sarvamVoice", "sarvamHinglishVoice"].includes(k)) out.add("voicePicker");
    }
  }
  return [...out];
}

const PROFILE_SECTIONS: Record<string, SectionId> = { channel: "channelProfile", posting: "posting" };
const TURNED_OFF = { error: "This part of the site is turned off" };

export function createDashboard(deps: ServerDeps): Server {
  const now = deps.now ?? (() => new Date());
  const ownerCtx: Ctx = { userId: deps.users?.ownerId ?? deps.store.storage().user, owner: true, email: null, store: deps.store, env: deps.env, own: [] };
  const envs = new Map<string, { env: NodeJS.ProcessEnv; own: string[] }>();
  const connect = deps.connect ?? createConnect({ env: deps.env });
  const appJobs = createJobs(now);
  const google = createGoogleSignIn({ env: deps.env, ...(deps.fetch ? { fetch: deps.fetch } : {}), now });
  const social = createSocialConnect({ env: deps.env, fetch: deps.fetch });
  const igConnect = deps.igConnect ?? createInstagramConnect({ env: deps.env });
  // S19.5: with users, YouTube tokens are kept sealed in MongoDB (the data folder's file without them).
  const users = deps.users;
  const vaults = users ? (id: string, dir: string) => users.tokens(id, dir) : undefined;
  const parallel = Math.max(1, Number.parseInt(deps.env.JOBS_PARALLEL ?? "", 10) || 1);

  /** The signed-in user's context (one user without E14's directory). */
  async function ctxFor(email: string | null, userId?: string): Promise<Ctx> {
    if (!deps.users) return { ...ownerCtx, email };
    const u = email ? await deps.users.forEmail(email) : await deps.users.forId(userId ?? deps.users.ownerId);
    let keys = envs.get(u.userId);
    if (!keys) {
      envs.set(u.userId, (keys = { env: await deps.users.envFor(u), own: await deps.users.ownKeys(u.userId) }));
      await syncOnce(u.userId, u.store);
    }
    return { ...u, email, ...keys };
  }

  /**
   * E21: the YouTube badge's state, from a real token refresh, kept 15 minutes per user. The cache key includes when the
   * token was made and the client, so connecting, disconnecting or changing the Google app checks again at once.
   */
  const ytCache = new Map<string, { key: string; status: YouTubeStatus; until: number }>();
  async function youtubeStatus(c: Ctx): Promise<YouTubeStatus> {
    if (!hasToken(c.store.dataDir, c.env)) return "none";
    let made = "unreadable";
    try {
      made = loadToken(c.store.dataDir, c.env)?.created ?? "none";
    } catch {
      // checkYouTube says "reconnect" for a token it can't open
    }
    const key = `${made}|${c.env.YT_CLIENT_ID ?? ""}`;
    const hit = ytCache.get(c.userId);
    if (hit && hit.key === key && hit.until > now().getTime()) return hit.status;
    const status = await checkYouTube({ clientId: c.env.YT_CLIENT_ID, clientSecret: c.env.YT_CLIENT_SECRET, dataDir: c.store.dataDir, env: c.env, fetch: deps.fetch });
    ytCache.set(c.userId, { key, status, until: now().getTime() + 15 * 60_000 });
    return status;
  }

  /** E21: once per user per server start, saved choices the feature config turned off move to the defaults. */
  const synced = new Set<string>();
  async function syncOnce(userId: string, store: Ctx["store"]): Promise<void> {
    if (synced.has(userId)) return;
    synced.add(userId);
    for (const line of await syncSaved(store).catch(() => [] as string[])) console.log(`settings (${userId}): ${line}`);
  }

  /**
   * E24: a user's quota today. The global default and the timezone are the owner's settings (deps.store); the user's own
   * limit is in theirs. With login off, the one user is the owner: no limit.
   */
  function quotaOf(u: { owner: boolean; store: Store }): Quota {
    const global = deps.store.cfg().quota;
    const limit = deps.users ? limitFor(u.owner, u.store.cfg().quota, global, deps.env) : null;
    return usageOf(u.store, limit, { tz: validTimezone(global.timezone), now: now(), refundFailed: global.refundFailed });
  }

  /** E24: Admin → Users: every user's usage and limit, the default and the latest changes. */
  async function adminUsers(): Promise<AdminUsers> {
    const global = deps.store.cfg().quota;
    const users: AdminUser[] = [];
    for (const a of await deps.users!.accounts()) {
      const u = await deps.users!.forId(a.userId);
      const q = quotaOf(u);
      const mine = u.store.cfg().quota;
      const m = resolveUserModels(u.store.rawCfg()); // E37: what their new videos use, and why
      const labelled = (field: OverrideField, e: EffectiveModel) => ({ ...e, label: modelLabel(field, e.provider, e.model) });
      users.push({ userId: a.userId, email: a.email, owner: u.owner, used: q.used, limit: q.limit, daily: mine.daily, unlimited: mine.unlimited, audio: labelled("audio", m.audio), llm: labelled("llm", m.llm), video: labelled("video", m.video) });
    }
    return {
      defaultDaily: global.defaultDaily,
      timezone: validTimezone(global.timezone),
      users,
      options: { audio: overrideOptions("audio"), llm: overrideOptions("llm"), video: overrideOptions("video") },
      audit: [...global.audit].reverse().slice(0, 50),
    };
  }

  /** E24: records an admin change in the owner's settings (who, what, old → new, when). */
  async function audit(c: Ctx, user: string, field: string, from: unknown, to: unknown, event = true): Promise<void> {
    const at = now().toISOString();
    await deps.store.updateConfig((raw) => {
      const q = ((raw.quota ??= {}) as { audit?: Parameters<typeof audited>[0] });
      q.audit = audited(q.audit ?? [], { at, by: c.email ?? c.userId, user, field, from: String(from), to: String(to) });
    });
    if (event) trackEvent("QuotaLimitChanged", { userId: c.userId, targetUserId: user.includes("@") ? undefined : user, field, from: String(from), to: String(to) });
  }

  /** E16: the key a user still needs for their AI (the owner's Claude may be the machine's login), or null. */
  function aiMissing(c: Ctx): string | null {
    return needKey(c.env, resolveChoices(c.store.cfg()).writer.provider); // E21: the writer that will actually run
  }

  /** #125: the Instagram badge, a real profile call at most every 15 minutes per user (cleared on connect and disconnect). */
  const igCache = new Map<string, { status: IgStatusView; until: number }>();
  async function instagramStatus(c: Ctx): Promise<IgStatusView> {
    const hit = igCache.get(c.userId);
    if (hit && hit.until > now().getTime()) return hit.status;
    const status = await igStatus(users?.instagram(c.userId) ?? null, { now: now().getTime(), fetch: deps.fetch });
    igCache.set(c.userId, { status, until: now().getTime() + 15 * 60_000 });
    return status;
  }
  /** #125: refreshes every user's Instagram token that is due, every 6 hours (the server's background job). */
  async function refreshInstagram(): Promise<void> {
    if (!users) return;
    for (const userId of await users.userIds()) {
      const r = await refreshIfDue(users.instagram(userId), { now: now().getTime(), fetch: deps.fetch }).catch(() => "unreachable" as const);
      if (r === "refreshed" || r === "needs-reconnect") igCache.delete(userId);
    }
  }
  if (users && deps.instagramRefresh !== false) {
    const timer = setInterval(() => void refreshInstagram().catch(() => undefined), 6 * 60 * 60_000);
    timer.unref();
  }

  /** Disconnect YouTube: revoke and delete the token, then rebuild the user's env (it carried the token, S19.5). */
  async function dropYouTube(c: Ctx): Promise<void> {
    await connect.disconnect({ userId: c.userId, dataDir: c.store.dataDir, env: c.env, vault: vaults?.(c.userId, c.store.dataDir) ?? null });
    await forgetYouTube(c.store); // S19.10: and everything YouTube told us, at once
    envs.delete(c.userId);
  }

  /**
   * S19.11 Delete Profile: first what lives elsewhere (YouTube's access revoked, cloned voices deleted at the provider,
   * stored videos), each best effort, then every record and folder of the user (users.deleteAccount).
   */
  async function deleteAccount(c: Ctx): Promise<void> {
    await dropYouTube(c).catch(() => {});
    const clones = c.store.cfg().video.clones as Record<string, Record<string, { id: string } | undefined> | undefined>;
    for (const p of ["fish", "sarvam"] as const) {
      const key = c.env[CLONE_KEYS[p].key]?.trim();
      for (const v of Object.values(clones[p] ?? {})) if (key && v?.id) await deleteVoice(p, v.id, { key, fetch: deps.fetch }).catch(() => {});
    }
    const blob = blobFromEnv(c.env, deps.fetch ?? fetch);
    for (const id of c.store.allRuns()) await removeRunFiles(c.store.runState(id), blob);
    await deps.users!.deleteAccount(c.userId);
    envs.delete(c.userId);
    ytCache.delete(c.userId);
    episodes.delete(c.userId);
    lasts.delete(c.userId);
  }

  /** Saves (or with null removes) a user's own keys after checking each; the user's env is rebuilt on the next request. */
  async function saveKeys(c: Ctx, values: [UserSecretName, string | null][]): Promise<string | null> {
    if (!deps.users) return "Keys are set in backend/.env on this dashboard";
    for (const [n, v] of values) {
      const bad = v === null ? null : checkSecret(n, v);
      if (bad) return bad;
    }
    for (const [n, v] of values) await deps.users.saveSecret(c.userId, n, v);
    envs.delete(c.userId);
    return null;
  }
  // DASHBOARD_ORIGIN: the tunnel's https address (behind Cloudflare Access), whose pages may press buttons.
  const tunnels = (deps.env.DASHBOARD_ORIGIN ?? "").split(",").map((o) => o.trim().replace(/\/+$/, "")).filter((o) => /^https:\/\/[^/]+$/.test(o));
  // The React frontend (E11): its pages call the API through its proxy (Origin = the frontend) or directly with CORS.
  const frontends = frontendOrigins(deps.env);
  const origins = [...tunnels, ...frontends];
  // Each user's own job and last job (E14); a video job counts against the limit for everyone.
  const jobs = new Map<string, Job>();
  const lasts = new Map<string, { cmd: string; code: number | null; ended: string; log: string }>();
  /** E18: users whose voice is being cloned right now (one at a time each). */
  const cloning = new Set<string>();
  // S18.6: voice samples: one at a time per user, and each kept in memory for an hour so playing it again costs nothing.
  const sampling = new Set<string>();
  const samples = new Map<string, { wav: Uint8Array; at: number }>();
  const SAMPLE_TTL_MS = 60 * 60 * 1000;
  const SAMPLES_KEPT = 100;

  const spawnCli =
    deps.spawnCli ??
    ((args: string[], log: string, env: NodeJS.ProcessEnv) => {
      const out = openSync(log, "a");
      return spawn(process.execPath, ["--import", "tsx", join(deps.root, "src", "cli.ts"), ...args], { cwd: deps.root, env, stdio: ["ignore", out, out], windowsHide: true });
    });

  // E17: videos waiting for the server, first come first served; one per user.
  const line: Waiting[] = [];
  const videosMaking = () => Math.max([...jobs.values()].filter((j) => HEAVY.has(j.cmd)).length, busyJobs(deps.root));

  const appZone = (c: Ctx) => {
    const zone = appSettings(c.store.cfg(), "en").timeZone;
    return zone === "auto" ? "UTC" : zone;
  };

  /** E50 (#187): where a story's video is; a finished or stopped one is written on its draft. */
  async function settleVideo(c: Ctx, store: PostStore, set: IdeaSet) {
    const run = runOfStory(set, c.store.allRuns().map((id) => c.store.runState(id)));
    const running = jobs.get(c.userId)?.cmd === "run" || !!liveLock(c.store.dataDir);
    const state = videoNow({ set, run, running, place: line.findIndex((w) => w.c.userId === c.userId) + 1, now: now() });
    const left = state.state === "making" && run ? timeLeftOf(c.store, run, now()) : null;
    const video = (await store.list<AppPost>(c.userId, "posts")).find((p) => p.setId === set.id && p.kind === "video" && !p.deletedAt);
    const detail = state.state === "ready" ? "check" : state.state === "stopped" ? "stopped" : null;
    if (video && detail && video.detail === "making") {
      const media = state.mp4 ? { media: [state.mp4] } : {};
      await store.put<AppPost>(c.userId, "posts", { ...video, ...media, detail, updatedAt: now().toISOString(), version: video.version + 1 }, video.version);
    }
    // #191: a stopped video gives the month's use back.
    if (state.state === "stopped") await release(store, c.userId, monthOf(now(), appZone(c)), now(), { videos: [set.id] });
    return { ...state, ...(left ? { minutes: left.minutes } : {}) };
  }

  function start(c: Ctx, cmd: string, args: string[] = [cmd], topic?: string): Started {
    const mine = jobs.get(c.userId);
    if (mine) return { ok: false, running: mine.cmd, error: `"${mine.cmd}" is still running` };
    const auto = liveLock(c.store.dataDir);
    if (auto) {
      const running = `autorun (${auto.date}'s scheduled videos)`;
      return { ok: false, running, error: `"${running}" is still running` };
    }
    if (HEAVY.has(cmd) && (line.length || videosMaking() >= parallel)) {
      if (line.some((w) => w.c.userId === c.userId)) return { ok: false, running: "your waiting video", error: "You already have a video waiting in line: cancel it or wait for it" };
      line.push({ c, cmd, args, ...(topic ? { topic } : {}), since: now().toISOString() });
      return { ok: true, log: "", queued: line.length };
    }
    return launch(c, cmd, args, topic);
  }

  /** Starts the waiting videos the server has room for, in order (a user busy with another job keeps their place). */
  function drain(): void {
    while (line.length && videosMaking() < parallel) {
      const i = line.findIndex((w) => !jobs.has(w.c.userId) && !liveLock(w.c.store.dataDir));
      if (i < 0) return;
      const [w] = line.splice(i, 1);
      launch(w!.c, w!.cmd, w!.args, w!.topic);
    }
  }
  // The scheduler's videos run in other processes: look again now and then, not only when one of ours ends.
  const drainTimer = setInterval(drain, 10_000);
  drainTimer.unref();

  function launch(c: Ctx, cmd: string, args: string[], topic?: string): Started {
    const logDir = join(c.store.dataDir, "logs");
    mkdirSync(logDir, { recursive: true });
    const log = join(logDir, `dashboard-${cmd}.log`);
    writeFileSync(log, ""); // each job starts a fresh log, so the terminal shows only this job
    // S19.8: a user's tick is only theirs. Without SHORTS_TICK_ONE it went through every user, from an env that no longer
    // has the site's shared YouTube app, so an approved video was never uploaded ("no YouTube login").
    const child = spawnCli(args, log, cmd === "tick" && deps.users ? { ...c.env, SHORTS_TICK_ONE: "1" } : c.env);
    jobs.set(c.userId, { cmd, args, child, pid: child.pid, started: now().toISOString(), log, ...(topic ? { topic } : {}) });
    const end = (code: number | null) => {
      lasts.set(c.userId, { cmd, code, ended: now().toISOString(), log });
      jobs.delete(c.userId);
      setImmediate(drain);
    };
    child.on("exit", (code) => end(code));
    child.on("error", () => end(-1));
    return { ok: true, log };
  }

  // The episodes a user made (their runs and posted list), cached for 10 s: /media serves only these from video/out.
  const episodes = new Map<string, { at: number; ids: Set<string> }>();
  function episodesOf(c: Ctx): Set<string> {
    const hit = episodes.get(c.userId);
    if (hit && Date.now() - hit.at < 10_000) return hit.ids;
    const ids = new Set<string>(c.store.posted.get().map((p) => p.episode));
    for (const id of c.store.allRuns()) {
      const ep = c.store.runState(id).episode;
      if (typeof ep === "string") ids.add(ep);
    }
    episodes.set(c.userId, { at: Date.now(), ids });
    return ids;
  }

  // ---------- E34 (issue #46): the download pack ----------
  /** Signs this server's download links (a fresh key each start: links live 10 minutes anyway). */
  const linkKey = randomBytes(32);
  /** Per user: download links and regenerations (a stolen session can't hammer the storage or the AI). */
  const limitLinks = createLimiter(30, 10 * 60_000);
  const limitRegen = createLimiter(10, 10 * 60_000);

  /** A finished video of this user's that still has its files; else why not. */
  function packRun(c: Ctx, id: string): { run: ReturnType<Store["runState"]> } | { status: number; error: string } {
    if (!id || !c.store.allRuns().includes(id)) return { status: 404, error: "No such video" };
    const run = c.store.runState(id);
    if (typeof run.episode !== "string" || !(run.render as { mp4?: string } | undefined)?.mp4) return { status: 400, error: "Available when the video is ready" };
    if (run.expired) return { status: 410, error: "This video's files were deleted 1 day after it was done" };
    return { run };
  }
  /** Where the video and cover are: a gs:// copy in Cloud Storage, else the local file. */
  function packFiles(run: RunData): { mp4: string; cover: string | null } {
    const blob = run.blob as { mp4?: string; cover?: string } | undefined;
    const mp4 = blob?.mp4 ?? (run.render as { mp4: string }).mp4;
    const cover = blob?.cover ?? (run.meta as { cover?: string } | undefined)?.cover ?? null;
    return { mp4, cover };
  }
  const packTitle = (run: RunData) => (run.meta as { title?: string } | undefined)?.title || (run.script as { title?: string } | undefined)?.title || String(run.episode);
  const packLayout = (run: RunData) => (isLayoutId(run.layout) ? run.layout : "reel");
  const packInfoOf = (run: RunData) => ({ title: packTitle(run), episode: String(run.episode), layout: packLayout(run), seconds: (run.video as { duration?: number } | undefined)?.duration ?? null, disclosure: disclosureOfRun(run) });

  /** The upload text with the AI (the user's AI on the cheap default text model): the whole set, or one field again. */
  async function writeMeta(c: Ctx, run: ReturnType<Store["runState"]>, field?: MetaField): Promise<PlatformMeta> {
    const lines = ((run.script as { lines?: string[] } | undefined)?.lines ?? []).map((l) => shown(l));
    const pinned = settingsOf(run, c.store.cfg()).language;
    const lang = metaLanguage(`${packTitle(run)} ${lines.join(" ")}`, pinned);
    const tpl = snapshotOf(run);
    const promptFor = createPrompts(join(deps.root, "prompts"), () => c.store.cfg());
    const text = promptFor("downloadmeta", {
      language: pinned,
      meta_language: lang === "hindi" ? "Hindi (Devanagari)" : lang === "hinglish" ? "Hinglish (Roman script)" : "English",
      template: tpl ? `${tpl.name}${tpl.category ? ` (${tpl.category})` : ""}` : "none",
      video_kind: packLayout(run) === "desktop" ? "a 16:9 video for YouTube's main feed" : "a 9:16 Short / Reel",
      title: packTitle(run),
      script: lines.map((l, i) => `${i}: ${l}`).join("\n"),
      shorts_rule: packLayout(run) === "desktop" ? "Never #shorts (it isn't a Short)." : "Include #shorts among the hashtags.",
      focus: field ? `Focus on a fresh, better \`${FIELDS[field]}.${field}\`; the other fields may stay close to the video's current text.` : "",
    });
    const ask: typeof realAsk = deps.ask ?? ((p, sch, o) => realAsk(p, sch, { ...o, env: c.env, llm: c.store.cfg().llm, ...(c.store.cfg().llm.provider === "claude" ? { model: o?.model ?? c.store.cfg().models.text } : {}) }));
    const { data, usage } = await ask(text, platformMetaSchema, { model: c.store.cfg().models.text, label: field ? `rewriting the ${field}` : "writing the upload text" });
    run.addCost(usage.usd, usage.ms, "download", usage);
    return fitMeta(data);
  }

  /** The saved upload text; on first open made from the video's own metadata, else written by the AI, then saved. */
  async function packMeta(c: Ctx, run: ReturnType<Store["runState"]>): Promise<{ meta: PlatformMeta; source: DownloadInfo["source"] }> {
    const saved = run.downloadMeta as { metadata?: unknown; source?: DownloadInfo["source"] } | undefined;
    const ok = platformMetaSchema.safeParse(saved?.metadata);
    if (ok.success) return { meta: ok.data, source: saved?.source ?? "draft" };
    const m = run.meta as { title?: string; description?: string; hashtags?: string[]; tags?: string[] } | undefined;
    const lines = ((run.script as { lines?: string[] } | undefined)?.lines ?? []).map((l) => shown(l));
    let meta: PlatformMeta;
    let source: DownloadInfo["source"];
    if (m?.title && typeof m.description === "string") {
      const lang = metaLanguage(`${m.title} ${lines.join(" ")}`, settingsOf(run, c.store.cfg()).language);
      meta = fromDraft({ title: m.title, description: m.description, hashtags: m.hashtags ?? [], tags: m.tags ?? [] }, lines[0] ?? m.title, lang, packLayout(run) !== "desktop");
      source = "draft";
    } else {
      meta = await writeMeta(c, run);
      source = "ai";
    }
    run.downloadMeta = { metadata: meta, source, at: now().toISOString() };
    run.save();
    return { meta, source };
  }

  /** The MP4's size: the local file's, or Cloud Storage's (one byte asked for, the total read from Content-Range). */
  async function packSize(c: Ctx, path: string): Promise<number | null> {
    if (!isGs(path)) return existsSync(path) ? statSync(path).size : null;
    const blob = blobFromEnv(c.env, deps.fetch ?? fetch);
    if (!blob || !blobAllowed(path, blob.bucket, c.userId)) return null;
    const r = await blob.open(path, "bytes=0-0").catch(() => null);
    void r?.body?.cancel();
    const total = /\/(\d+)$/.exec(r?.headers.get("content-range") ?? "")?.[1];
    return total ? Number(total) : null;
  }

  /** A file of the pack as chunks: a local file (only this user's) or a Cloud Storage object (only under their folder). */
  async function packStream(c: Ctx, path: string, range?: string): Promise<{ body: AsyncIterable<Uint8Array>; status: number; headers: Record<string, string> } | null> {
    if (isGs(path)) {
      const blob = blobFromEnv(c.env, deps.fetch ?? fetch);
      if (!blob || !blobAllowed(path, blob.bucket, c.userId)) return null;
      const r = await blob.open(path, range).catch(() => null);
      if (!r?.body) return null;
      const headers: Record<string, string> = {};
      for (const h of ["content-length", "content-range"]) {
        const v = r.headers.get(h);
        if (v) headers[h] = v;
      }
      return { body: Readable.fromWeb(r.body as import("node:stream/web").ReadableStream), status: r.status === 206 ? 206 : 200, headers };
    }
    const file = isAbsolute(path) ? path : resolve(deps.root, path);
    if (!existsSync(file) || !statSync(file).isFile() || !mediaAllowed(c, file)) return null;
    const size = statSync(file).size;
    const r = range ? parseRange(range, size) : null;
    if (range && !r) return { body: (async function* () {})(), status: 416, headers: { "content-range": `bytes */${size}` } };
    return r
      ? { body: createReadStream(file, r), status: 206, headers: { "content-length": String(r.end - r.start + 1), "content-range": `bytes ${r.start}-${r.end}/${size}` } }
      : { body: createReadStream(file), status: 200, headers: { "content-length": String(size) } };
  }

  /** The "Downloaded" badge: when it was first downloaded, and how often. */
  function markDownloaded(c: Ctx, id: string): void {
    const run = c.store.runState(id);
    const d = (run.downloads as { first?: string; count?: number } | undefined) ?? {};
    run.downloads = { first: d.first ?? now().toISOString(), count: (d.count ?? 0) + 1, last: now().toISOString() };
    run.save();
  }

  async function downloadRoutes(c: Ctx, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const get = req.method === "GET" || req.method === "HEAD";
    const post = req.method === "POST";
    const platform = url.searchParams.get("platform") === "instagram" ? "instagram" : "youtube";
    if (get && url.pathname === "/api/download/file") {
      // The link must be this server's, unexpired and made for the signed-in user: anyone else gets 404 (#46: ownership).
      const claims = readLink(url.searchParams.get("t") ?? "", linkKey, now().getTime());
      if (!claims || claims.u !== c.userId) {
        if (claims) secLog("forbidden", { ip: "-", method: req.method, path: url.pathname, origin: "download link of another user" });
        return json(res, 404, { error: "This download link is invalid or expired: open Download again" });
      }
      const got = packRun(c, claims.r);
      if ("error" in got) return json(res, got.status, { error: got.error });
      const { run } = got;
      const files = packFiles(run);
      const info = packInfoOf(run);
      const layout = packLayout(run);
      if (claims.k === "zip") {
        const { meta } = await packMeta(c, run);
        const video = await packStream(c, files.mp4);
        if (!video) return json(res, 404, { error: "The video file is gone" });
        const cover = files.cover ? await packStream(c, files.cover) : null;
        const entries: ZipEntry[] = [
          { name: fileNameFor("video", info.title, run.date, layout), data: video.body },
          ...(cover && files.cover ? [{ name: fileNameFor("cover", info.title, run.date, layout, extname(files.cover) || ".jpg"), data: cover.body }] : []),
          { name: "metadata.txt", data: Buffer.from(metadataText(meta, info), "utf8") },
          { name: "metadata.json", data: Buffer.from(metadataJson(meta, info), "utf8") },
        ];
        res.writeHead(200, { "content-type": "application/zip", "content-disposition": attachment(fileNameFor("zip", info.title, run.date, layout)), "cache-control": "no-store" });
        markDownloaded(c, run.date);
        trackEvent("DownloadAllZip", { userId: c.userId, runId: run.date, layout, platform: claims.p });
        await writeZip(res, entries, now());
        return void res.end();
      }
      const path = claims.k === "cover" ? files.cover : files.mp4;
      if (!path) return json(res, 404, { error: "This video has no thumbnail" });
      const range = claims.k === "video" && typeof req.headers.range === "string" ? req.headers.range : undefined;
      const s = await packStream(c, path, range);
      if (!s) return json(res, 404, { error: "The file is gone" });
      const name = claims.k === "cover" ? fileNameFor("cover", info.title, run.date, layout, extname(path) || ".jpg") : fileNameFor("video", info.title, run.date, layout);
      res.writeHead(s.status, { ...s.headers, "content-type": claims.k === "cover" ? (TYPES[extname(path).toLowerCase()] ?? "image/jpeg") : "video/mp4", "content-disposition": attachment(name), "accept-ranges": "bytes", "cache-control": "no-store" });
      if (s.status === 416) return void res.end();
      if (!range || /^bytes=0-/.test(range)) {
        markDownloaded(c, run.date);
        trackEvent("VideoDownloaded", { userId: c.userId, runId: run.date, layout, platform: claims.p, kind: claims.k });
      }
      return void Readable.from(s.body).on("error", () => res.destroy()).pipe(res);
    }
    const got = packRun(c, url.searchParams.get("run") ?? "");
    if ("error" in got) return json(res, got.status, { error: got.error });
    const { run } = got;
    if (get && url.pathname === "/api/download/info") {
      const files = packFiles(run);
      const info = packInfoOf(run);
      const layout = packLayout(run);
      const { meta, source } = await packMeta(c, run);
      const body: DownloadInfo = {
        runId: run.date,
        episode: info.episode,
        title: info.title,
        layout,
        fileName: fileNameFor("video", info.title, run.date, layout),
        coverFileName: files.cover ? fileNameFor("cover", info.title, run.date, layout, extname(files.cover) || ".jpg") : null,
        zipFileName: fileNameFor("zip", info.title, run.date, layout),
        seconds: info.seconds,
        width: LAYOUTS[layout].width,
        height: LAYOUTS[layout].height,
        sizeBytes: await packSize(c, files.mp4),
        metadata: meta,
        source,
        limits: PACK_LIMITS,
        disclosure: info.disclosure,
        downloaded: (run.downloads as { first?: string } | undefined)?.first ?? null,
        connectPrompt: sectionVisible("youtubeStatusBadge") && !hasToken(c.store.dataDir, c.env),
      };
      return json(res, 200, body);
    }
    if (post && url.pathname === "/api/download/meta") {
      const body = await readBody(req);
      const { meta } = await packMeta(c, run);
      const edit = parseEdit(body, meta);
      if ("error" in edit) return json(res, 400, { error: edit.error });
      const fresh = c.store.runState(run.date);
      fresh.downloadMeta = { metadata: edit.meta, source: "edited", at: now().toISOString() };
      fresh.save();
      return json(res, 200, { message: "Saved: the next download uses it", metadata: edit.meta });
    }
    if (post && url.pathname === "/api/download/regenerate") {
      const field = url.searchParams.get("field") as MetaField;
      if (!(field in FIELDS)) return json(res, 400, { error: `field is one of ${Object.keys(FIELDS).join(", ")}` });
      if (!limitRegen.hit(c.userId)) return json(res, 429, { error: "Too many rewrites: wait a few minutes" });
      if (aiMissing(c)) return json(res, 400, { error: aiMissing(c) });
      const { meta } = await packMeta(c, run);
      const costs = run.costs.length;
      const next = withField(meta, await writeMeta(c, run, field), field);
      run.downloadMeta = { metadata: next, source: "edited", at: now().toISOString() };
      run.save();
      const usd = run.costs.slice(costs).reduce((a, x) => a + x.usd, 0);
      trackEvent("MetadataRegenerated", { userId: c.userId, runId: run.date, field, platform: FIELDS[field], costUsd: usd });
      return json(res, 200, { message: `New ${field} written ($${usd.toFixed(4)})`, metadata: next });
    }
    if (post && url.pathname === "/api/download/link") {
      const kind = url.searchParams.get("kind") as DownloadKind;
      if (!["video", "cover", "zip"].includes(kind)) return json(res, 400, { error: "kind is video, cover or zip" });
      if (kind === "cover" && !packFiles(run).cover) return json(res, 404, { error: "This video has no thumbnail" });
      if (!limitLinks.hit(c.userId)) {
        res.setHeader("retry-after", String(limitLinks.retryAfter(c.userId)));
        return json(res, 429, { error: "Too many downloads in a short time: wait a few minutes" });
      }
      const expires = now().getTime() + LINK_TTL_MS;
      const t = signLink({ u: c.userId, r: run.date, k: kind, p: platform, e: expires }, linkKey);
      const info = packInfoOf(run);
      const files = packFiles(run);
      const fileName = fileNameFor(kind, info.title, run.date, packLayout(run), files.cover ? extname(files.cover) || ".jpg" : ".jpg");
      return json(res, 200, { url: `/api/download/file?t=${encodeURIComponent(t)}`, expiresAt: new Date(expires).toISOString(), fileName });
    }
    if (post && url.pathname === "/api/download/copied") {
      const field = url.searchParams.get("field") as MetaField;
      if (!(field in FIELDS)) return json(res, 400, { error: "unknown field" });
      trackEvent("MetadataCopied", { userId: c.userId, runId: run.date, field, platform: FIELDS[field] });
      res.writeHead(204);
      return void res.end();
    }
    return json(res, 404, { error: "not found" });
  }

  /** E33: where a retry starts, with every finished step's saved files checked (a stored gs:// copy counts as there). */
  async function retryPlan(c: Ctx, run: RunData, making: readonly string[], mode: RetryMode, step?: string): Promise<ResumePlan> {
    const cps = checkpointsOf(run);
    const blob = run.blob as Record<string, string> | undefined;
    const stored = (path: string) => !!blob && Object.values(blob).some((v) => typeof v === "string" && isGs(v) && basename(v).endsWith(basename(path)));
    const missing: string[] = [];
    if (mode === "resume") for (const s of making) if (run.done.includes(s) && (await badFiles(cps[s]?.files, stored)).length) missing.push(s);
    return resumePlan(run, making, { mode, ...(step ? { step } : {}), missing });
  }
  function previewOf(p: ResumePlan, mode: RetryMode): RetryPreview {
    const name = (s: string) => STEP_LABEL[s] ?? s;
    return { mode, from: p.from, fromLabel: p.from ? name(p.from) : null, reused: p.reused.map(name), rerun: p.rerun.map(name), missing: p.missing.map(name), legacy: p.legacy, retries: p.retries, maxRetries: p.maxRetries, estimateUsd: p.estimateUsd, estimateMs: p.estimateMs };
  }
  const fail500 = (res: ServerResponse) => (e: unknown) => (res.headersSent ? res.destroy() : json(res, 500, { error: e instanceof Error ? e.message : String(e) }));

  /** A file this user may see: their own data folder and archive, and their own episodes in the shared video/out. */
  function mediaAllowed(c: Ctx, file: string): boolean {
    const cfg = c.store.cfg();
    const others = deps.users ? [join(deps.root, "data", "users"), resolve(deps.root, cfg.archive.root, "users")] : [];
    if (others.some((d) => insideRoots(file, [d]))) return false; // the owner's folders hold the other users' folders
    if (insideRoots(file, [c.store.dataDir, resolve(deps.root, cfg.archive.root)])) return true;
    if (!insideRoots(file, [resolve(deps.root, cfg.video.project, "out"), resolve(deps.root, cfg.video.project, "public", "images")])) return false; // E43: its pictures
    if (!deps.users) return true;
    const ep = episodeOfFile(file);
    return !!ep && episodesOf(c).has(ep);
  }

  /** E15: a gs:// URL streams from Cloud Storage (Range passes through), only under users/<the request's user>/. */
  async function blobMedia(c: Ctx, req: IncomingMessage, res: ServerResponse, url: string): Promise<void> {
    const blob = blobFromEnv(c.env, deps.fetch ?? fetch);
    if (!blob || !blobAllowed(url, blob.bucket, c.userId)) return json(res, 404, { error: "not found" });
    const r = await blob.open(url, typeof req.headers.range === "string" ? req.headers.range : undefined).catch(() => null);
    if (!r?.body) return json(res, 404, { error: "not found" });
    const headers: Record<string, string> = { "accept-ranges": "bytes", "cache-control": "private, max-age=300" };
    for (const h of ["content-type", "content-length", "content-range"]) {
      const v = r.headers.get(h);
      if (v) headers[h] = v;
    }
    res.writeHead(r.status === 206 ? 206 : 200, headers);
    Readable.fromWeb(r.body as import("node:stream/web").ReadableStream).on("error", () => res.destroy()).pipe(res);
  }

  function media(c: Ctx, req: IncomingMessage, res: ServerResponse, p: string): void {
    if (isGs(p)) return void blobMedia(c, req, res, p).catch(() => (res.headersSent ? res.destroy() : json(res, 404, { error: "not found" })));
    const file = isAbsolute(p) ? p : resolve(deps.root, p);
    if (!p || !existsSync(file) || !statSync(file).isFile() || !mediaAllowed(c, file)) return json(res, 404, { error: "not found" });
    const size = statSync(file).size;
    const type = TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
    const range = req.headers.range;
    if (range) {
      const r = parseRange(range, size);
      if (!r) {
        res.writeHead(416, { "content-range": `bytes */${size}` });
        return void res.end();
      }
      res.writeHead(206, { "content-type": type, "content-length": r.end - r.start + 1, "content-range": `bytes ${r.start}-${r.end}/${size}`, "accept-ranges": "bytes" });
      return void createReadStream(file, r).pipe(res);
    }
    res.writeHead(200, { "content-type": type, "content-length": size, "accept-ranges": "bytes" });
    createReadStream(file).pipe(res);
  }

  const trustCf = deps.env.TRUST_CF_CONNECTING_IP === "1";
  // API_RATE_SCALE multiplies every limit (the e2e fixture's many tests share one address); never below 1.
  const scale = Math.max(1, Number(deps.env.API_RATE_SCALE) || 1);
  const limitAll = createLimiter(LIMITS.all.max * scale, LIMITS.all.windowMs);
  const limitWrites = createLimiter(LIMITS.writes.max * scale, LIMITS.writes.windowMs);
  const limitAuth = createLimiter(LIMITS.auth.max * scale, LIMITS.auth.windowMs);
  const server = createServer((req, res) => {
    try {
      const port = (req.socket.localPort ?? PORT) as number;
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
      const cors = corsHeaders(req.headers.origin, frontends);
      for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);
      // CORS preflight from an allowed frontend: say which methods and headers it may use.
      if (req.method === "OPTIONS" && cors["access-control-allow-origin"] && String(req.headers.host ?? "") === `127.0.0.1:${port}`) {
        res.writeHead(204);
        return void res.end();
      }
      const ip = clientIp(req, trustCf);
      if (!allowed(req, port, origins)) {
        secLog("forbidden", { ip, method: req.method, path: (req.url ?? "").split("?")[0], origin: req.headers.origin });
        return json(res, 403, { error: "forbidden" });
      }
      const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
      // #24: per-address limits: every request, writes, and the sign-in routes (stricter).
      const write = req.method !== "GET" && req.method !== "HEAD";
      const signIn = write && url.pathname.startsWith("/api/auth/") && url.pathname !== "/api/auth/logout";
      const over = !limitAll.hit(ip) ? limitAll : write && !limitWrites.hit(ip) ? limitWrites : signIn && !limitAuth.hit(ip) ? limitAuth : null;
      if (over) {
        secLog("rate-limited", { ip, method: req.method, path: url.pathname });
        res.setHeader("retry-after", String(over.retryAfter(ip)));
        return json(res, 429, { error: "Too many requests: wait a minute and try again" });
      }
      const fail = (e: unknown) => json(res, 500, { error: e instanceof Error ? e.message : String(e) });
      if (url.pathname.startsWith("/api/auth/")) return void authRoutes(req, res, url).catch(fail);
      // Google's redirect after Connect YouTube: a cross-site navigation, so no session cookie; `state` says who.
      if (req.method === "GET" && (url.pathname === "/api/linkedin-account/callback" || url.pathname === "/api/x/callback")) return void socialCallback(req, res, url, url.pathname === "/api/x/callback" ? "x" : "linkedin").catch(fail);
      if (req.method === "GET" && url.pathname === "/api/youtube/callback") return void youtubeCallback(req, res, url).catch(fail);
      // Instagram's redirect (#124): the same cross-site case; `state` says who.
      if (req.method === "GET" && url.pathname === "/api/instagram/callback") return void instagramCallback(req, res, url).catch(fail);
      // #126: Instagram fetches a Reel's video from here: public, but only with a link this server signed for that video.
      if (req.method === "GET" && url.pathname === "/api/instagram/media") return void instagramMedia(res, url).catch(fail);
      // E54 (#219): a platform fetches a post's picture or video: public, but only with a link we signed just now.
      if (req.method === "GET" && url.pathname === "/api/app/media") return void postMedia(res, url).catch(fail);
      // Login on (E13): every other route needs a signed-in session, and runs as that user (E14).
      if (!deps.auth) return routes(req, res, url, port, ownerCtx);
      return void deps.auth
        .session(sessionCookie(req.headers.cookie))
        .then(async (email) => (email ? routes(req, res, url, port, await ctxFor(email)) : json(res, 401, { error: "login required" })))
        .catch(fail);
    } catch (e) {
      return json(res, 500, { error: e instanceof Error ? e.message : String(e) });
    }
  });
  server.on("close", () => clearInterval(drainTimer));
  // E32: a Recording Studio upload (up to RECORDING_MAX_MB) may take longer than Node's 5-minute default on a slow
  // connection; headers must still arrive within a minute.
  server.requestTimeout = 30 * 60_000;
  server.headersTimeout = 60_000;
  return server;

  /** /api/auth/*: who is signed in, ask for a code, check it (sets the session cookie), log out. Open without a session. */
  async function authRoutes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const auth = deps.auth;
    const token = sessionCookie(req.headers.cookie);
    if ((req.method === "GET" || req.method === "HEAD") && url.pathname === "/api/auth/me") {
      const email = auth ? await auth.session(token) : null;
      // E46 (#162): the signed-out screen of the new app. No price set = the price sentence is hidden.
      if (!email) return json(res, 200, { enabled: !!auth, ...(sectionVisible("unifiedApp") ? { newApp: { price: deps.env.PLAN_PRICE?.trim() || null, google: !!auth && google.on } } : {}) });
      const c = await ctxFor(email);
      return json(res, 200, { enabled: true, email, userId: c.userId, owner: c.owner });
    }
    // E46 (#163): Continue with Google, only with the new app and a Google client set.
    if (req.method === "GET" && url.pathname.startsWith("/api/auth/google")) {
      if (!auth || !google.on || !sectionVisible("unifiedApp")) return json(res, 404, { error: "not found" });
      if (url.pathname === "/api/auth/google") {
        const s = google.start();
        return void res.writeHead(302, { location: s.url, "set-cookie": s.cookie, "cache-control": "no-store" }).end();
      }
      if (url.pathname !== "/api/auth/google/callback") return json(res, 404, { error: "not found" });
      const clear = `${GOOGLE_COOKIE}=; HttpOnly; SameSite=Lax; Path=/api/auth/google; Max-Age=0`;
      try {
        const s = await auth.signInVerified(await google.finish(req.headers.cookie, url.searchParams), String(req.headers["user-agent"] ?? ""));
        secLog("login.ok", { ip: clientIp(req, trustCf), email: maskEmail(s.email) });
        trackEvent("LoginSucceeded", { userId: (await ctxFor(s.email)).userId });
        const secure = (deps.env.GOOGLE_SIGNIN_REDIRECT_URL ?? "").startsWith("https://");
        // A page that moves on by itself: a redirect would still count as coming from Google, and the Strict session cookie would be left out.
        const to = "/dashboard"; // a new user is sent on to the two questions, anyone else to Create
        return void res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "set-cookie": [setCookie(s.token, s.maxAgeSeconds, secure), clear] }).end(`<!doctype html><meta http-equiv="refresh" content="0;url=${to}"><title>Signing in…</title><a href="${to}">Continue</a>`);
      } catch (e) {
        secLog("login.failed", { ip: clientIp(req, trustCf), path: url.pathname, reason: e instanceof Error ? e.message : String(e) });
        return void res.writeHead(302, { location: "/login?google=failed", "set-cookie": clear }).end();
      }
    }
    if (req.method !== "POST") return json(res, 404, { error: "not found" });
    if (!auth) return json(res, 404, { error: "Login is off: it needs MongoDB and email (SMTP) settings in backend/.env" });
    const body = await readBody(req).catch((e: unknown) => e as Error);
    if (body instanceof Error) return json(res, 400, { error: body.message });
    try {
      if (url.pathname === "/api/auth/request") {
        try {
          await auth.request(body.email, clientIp(req, trustCf));
          secLog("login.code-requested", { ip: clientIp(req, trustCf), email: maskEmail(body.email) });
        } catch (e) {
          if (e instanceof AuthError) throw e;
          return json(res, 502, { error: `Couldn't send the email: ${e instanceof Error ? e.message : String(e)}` });
        }
        return json(res, 200, { message: "Code sent: check your email (and the spam folder)" });
      }
      if (url.pathname === "/api/auth/verify") {
        const s = await auth.verify(body.email, body.code, String(req.headers["user-agent"] ?? ""));
        secLog("login.ok", { ip: clientIp(req, trustCf), email: maskEmail(s.email) });
        trackEvent("LoginSucceeded", { userId: (await ctxFor(s.email)).userId }); // #22
        res.setHeader("set-cookie", setCookie(s.token, s.maxAgeSeconds, String(req.headers.origin ?? "").startsWith("https://")));
        return json(res, 200, { message: "Signed in", email: s.email });
      }
      if (url.pathname === "/api/auth/logout") {
        await auth.logout(token);
        res.setHeader("set-cookie", setCookie("", 0, String(req.headers.origin ?? "").startsWith("https://")));
        return json(res, 200, { message: "Logged out" });
      }
    } catch (e) {
      if (e instanceof AuthError) {
        secLog("login.failed", { ip: clientIp(req, trustCf), path: url.pathname, status: e.status, email: maskEmail(body.email), reason: e.message });
        return json(res, e.status, { error: e.message });
      }
      throw e;
    }
    return json(res, 404, { error: "not found" });
  }

  /** Back from Google: save the token in the user's folder, fill their profile from their channel, measure it. */
  /** #126: a link Instagram can open for one video (30 minutes), bound to its user and purpose. Needs PUBLIC_BASE_URL. */
  function instagramMediaUrl(c: Ctx, runId: string): string | null {
    const base = deps.env.PUBLIC_BASE_URL?.trim().replace(/\/$/, "");
    if (!base) return null;
    const t = signLink({ u: c.userId, r: runId, k: "video", p: "instagram", e: now().getTime() + 30 * 60_000 }, linkKey);
    return `${base}/api/instagram/media?t=${encodeURIComponent(t)}`;
  }
  async function postMedia(res: ServerResponse, url: URL): Promise<void> {
    const claims = sectionVisible("unifiedApp") ? readMedia(url.searchParams.get("t") ?? "", now().getTime()) : null;
    if (!claims) return void json(res, 404, { error: "Not found" });
    const c = await ctxFor(null, claims.u);
    const store = deps.posts ?? filePosts(c.store.dataDir);
    const post = await store.get<AppPost>(c.userId, "posts", claims.id);
    if (!post || post.deletedAt) return void json(res, 404, { error: "Not found" });
    if (claims.n < 0) {
      const set = post.setId ? await store.get<IdeaSet>(c.userId, "sets", post.setId) : null;
      const run = set && runOfStory(set, c.store.allRuns().map((id) => c.store.runState(id)));
      const video = run && (await packStream(c, packFiles(run).mp4));
      if (!video) return void json(res, 404, { error: "The video file is gone" });
      res.writeHead(200, { "content-type": "video/mp4", "cache-control": "private, no-store", ...video.headers });
      for await (const chunk of video.body) res.write(chunk);
      return void res.end();
    }
    const props = cardsOf(post, appSettings(c.store.cfg(), "en").name)[claims.n];
    if (!props) return void json(res, 404, { error: "Not found" });
    const jpeg = await card(join(c.store.dataDir, "cards"), props, post.photo ?? undefined, deps.drawCard ?? drawCard(deps.root));
    res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "private, no-store" });
    res.end(jpeg);
  }
  async function instagramMedia(res: ServerResponse, url: URL): Promise<void> {
    const claims = readLink(url.searchParams.get("t") ?? "", linkKey, now().getTime());
    if (!claims || claims.p !== "instagram" || claims.k !== "video" || !sectionVisible("instagramConnection")) return void json(res, 404, { error: "Not found" });
    const c = await ctxFor(null, claims.u);
    const got = packRun(c, claims.r);
    if ("error" in got) return void json(res, got.status, { error: got.error });
    const video = await packStream(c, packFiles(got.run).mp4);
    if (!video) return void json(res, 404, { error: "The video file is gone" });
    res.writeHead(200, { "content-type": "video/mp4", "cache-control": "private, no-store", ...video.headers });
    for await (const chunk of video.body) res.write(chunk);
    res.end();
  }
  /**
   * #126: publishes a video to the user's Instagram (Approve, the retry, the manual call). One at a time per video; a
   * published one is never posted again. Saves the result on the run as `platforms.instagram`.
   */
  async function publishInstagramFor(c: Ctx, ep: string): Promise<{ ok: true; state: IgPublishState } | { ok: false; error: string }> {
    const run = runForEpisode(c.store, ep);
    if (!run) return { ok: false, error: `No run made ${ep}` };
    const connection = await (users?.instagram(c.userId) ?? null)?.load();
    if (!connection) return { ok: false, error: "Connect Instagram first (Profile → Connect Instagram)" };
    const videoUrl = instagramMediaUrl(c, String(run.date));
    if (!videoUrl) return { ok: false, error: "Set PUBLIC_BASE_URL so Instagram can fetch the video" };
    // #127: the same upload text the download pack shows (edited or made from the video's own metadata, once).
    const { meta: upload } = await packMeta(c, run);
    const caption = instagramCaption(upload.instagram) || upload.youtube.title || ep;
    const prior = (run.platforms as { instagram?: IgPublishState } | undefined)?.instagram;
    // #130: a 16:9 or out-of-range video is refused for Instagram only, with what to do; nothing is sent.
    const problem = reelProblem({ layout: packLayout(run), seconds: typeof (run.video as { duration?: unknown } | undefined)?.duration === "number" ? (run.video as { duration: number }).duration : null });
    if (problem) {
      const state: IgPublishState = { status: "failed", attempts: (prior?.attempts ?? 0) + 1, at: now().toISOString(), error: problem, retryable: false };
      run.platforms = { ...((run.platforms as object | undefined) ?? {}), instagram: state };
      run.save();
      return { ok: true, state };
    }
    const out = await withPublishLock(`${c.userId}:${ep}:instagram`, async () => {
      const started = now().getTime();
      trackEvent("PublishStarted", { userId: c.userId, platform: "instagram", episode: ep });
      const state = await publishReel({ connection, videoUrl, caption, isAiGenerated: disclosureOfRun(run).required, prior });
      const durationMs = now().getTime() - started;
      if (state.status === "published") trackEvent("PublishSucceeded", { userId: c.userId, platform: "instagram", episode: ep, durationMs });
      else trackEvent("PublishFailed", { userId: c.userId, platform: "instagram", episode: ep, errorType: state.retryable ? "retryable" : "permanent", retryable: state.retryable ?? false, durationMs });
      run.platforms = { ...((run.platforms as object | undefined) ?? {}), instagram: state };
      run.note(state.status === "published" ? `instagram: published ${state.permalink ?? ""}`.trim() : `instagram: ${state.error ?? "failed"}`);
      run.save();
      return state;
    });
    if (!out) return { ok: false, error: "Instagram is already publishing this video" };
    return { ok: true, state: out };
  }

  /** #128: after Approve, starts the Instagram publish when it's connected and wanted. Returns the note for the answer. */
  async function instagramOnApprove(c: Ctx, ep: string, wanted: boolean): Promise<string> {
    if (!sectionVisible("instagramConnection") || !wanted) return "";
    const connected = await (users?.instagram(c.userId)?.load() ?? Promise.resolve(null));
    if (!connected) return " Connect Instagram (Profile) to publish there too.";
    void publishInstagramFor(c, ep).catch(() => undefined);
    return " Publishing to Instagram now: its status shows on the draft.";
  }

  function fromCookie(req: IncomingMessage, url: URL): Record<string, string> {
    const from = safeBack(url.searchParams.get("from"));
    return from ? { "set-cookie": backCookie(from, String(req.headers["x-forwarded-proto"] ?? "") === "https") } : {};
  }

  /** #203: the four places a post can go, as the new app shows them. */
  const PLATFORM_NAMES = { youtube: "YouTube", instagram: "Instagram", linkedin: "LinkedIn", x: "X" } as const;

  async function appAccounts(c: Ctx): Promise<AppAccount[]> {
    const soon = (platform: AppAccount["platform"], note = "Coming soon"): Omit<AppAccount, "waiting"> => ({ platform, state: "soon", account: null, note });
    const yt = await youtubeStatus(c).catch((): YouTubeStatus => "reconnect");
    const youtube: Omit<AppAccount, "waiting"> = !c.env.YT_CLIENT_ID && yt === "none" ? soon("youtube", "Google is checking our app") : { platform: "youtube", state: yt === "connected" ? "connected" : yt === "reconnect" ? "again" : "off", account: yt === "none" ? null : c.store.cfg().channel.trim() || null, note: null };
    let instagram = soon("instagram");
    if (sectionVisible("instagramConnection") && users) {
      const ig = await instagramStatus(c);
      const personal = ig.status !== "none" && (await users.instagram(c.userId)?.load())?.accountType === "PERSONAL";
      instagram = { platform: "instagram", state: personal ? "personal" : ig.status === "connected" ? "connected" : ig.status === "reconnect" ? "again" : ig.status === "unreachable" ? "unchecked" : "off", account: ig.username ? `@${ig.username}` : null, note: personal ? SWITCH_STEPS : null };
    }
    const others = await Promise.all(
      (["linkedin", "x"] as const).map(async (platform) => {
        const s = await socialState(deps.env, platform, c.userId, users?.social(c.userId, platform) ?? null, { now: now().getTime(), fetch: deps.fetch }).catch(() => ({ state: "unchecked" as const, account: null }));
        return { platform, ...s, note: s.state === "soon" ? "Coming soon" : null };
      }),
    );
    const posts = await (deps.posts ?? filePosts(c.store.dataDir)).list<Stored<AppPost> & AppPost>(c.userId, "posts");
    const test = deps.accountStates?.() ?? {};
    const gate = (a: Omit<AppAccount, "waiting">): Omit<AppAccount, "waiting"> => {
      const set = features().platforms[a.platform];
      if (test[a.platform]) return { ...a, state: test[a.platform]!, note: test[a.platform] === "soon" ? (a.note ?? "Coming soon") : null };
      return set === "open" ? a : soon(a.platform, set === "checking" ? `${a.platform === "youtube" ? "Google" : PLATFORM_NAMES[a.platform]} is checking our app` : "Coming soon");
    };
    return [youtube, instagram, ...others].map((a) => ({ ...gate(a), waiting: onlyFor(posts, a.platform) }));
  }

  async function instagramCallback(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const came = readBack(req.headers.cookie);
    const back = (q: string) => {
      const location = came ? backWith(came, q.startsWith("connected") ? "connected" : "notconnected", "instagram") : `/dashboard/profile?instagram=${encodeURIComponent(q)}`;
      res.writeHead(302, { location, "cache-control": "no-store", ...(came ? { "set-cookie": backCookie(null, false) } : {}) });
      res.end();
    };
    if (!sectionVisible("instagramConnection")) return back("Instagram isn't available right now");
    try {
      const done = await igConnect.finish(url.searchParams, (userId) => users?.instagram(userId) ?? null);
      trackEvent("InstagramConnected", { userId: done.userId, platform: "instagram", accountType: done.connection.accountType });
      return back("connected");
    } catch (e) {
      if (!(e instanceof InstagramError)) secLog("instagram.connect-failed", { reason: "unexpected" });
      return back(e instanceof Error ? e.message : String(e));
    }
  }

  async function youtubeCallback(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const came = readBack(req.headers.cookie);
    const back = (q: string) => {
      const location = came ? backWith(came, q.startsWith("connected") ? "connected" : "notconnected", "youtube") : `/dashboard/profile?youtube=${encodeURIComponent(q)}`;
      res.writeHead(302, { location, "cache-control": "no-store", ...(came ? { "set-cookie": backCookie(null, false) } : {}) });
      res.end();
    };
    let done: Awaited<ReturnType<Connect["finish"]>>;
    try {
      done = await connect.finish(url.searchParams, vaults);
    } catch (e) {
      return back(e instanceof Error ? e.message : String(e));
    }
    envs.delete(done.userId); // S19.5: the new token travels in the user's env
    const c = await ctxFor(null, done.userId);
    episodes.delete(c.userId);
    if (!done.channel) return back("Connected, but this Google account has no YouTube channel: connect the account that owns your channel");
    const ch = done.channel;
    await c.store.updateConfig((raw) => applyChannel(raw, ch));
    if (c.env.YT_API_KEY) start(c, "seed", ["seed"]); // your Shorts and your normal views, in the background
    return back("connected");
  }

  /** #208: nothing is sent to that platform from here on; its scheduled posts go back to Drafts. */
  function detach(c: Ctx, platform: AppAccount["platform"]) {
    return detachPlatform(deps.posts ?? filePosts(c.store.dataDir), c.userId, platform, now().toISOString());
  }

  async function socialCallback(req: IncomingMessage, res: ServerResponse, url: URL, platform: Social): Promise<void> {
    const came = readBack(req.headers.cookie) ?? "/dashboard/accounts";
    const done = await social.finish(platform, url.searchParams, (userId) => users?.social(userId, platform) ?? null).then(
      () => true,
      () => false,
    );
    res.writeHead(302, { location: backWith(came, done ? "connected" : "notconnected", platform), "cache-control": "no-store", "set-cookie": backCookie(null, false) });
    res.end();
  }

  /** Every other route (behind the session check when login is on), for the request's user. */
  function routes(req: IncomingMessage, res: ServerResponse, url: URL, port: number, c: Ctx): void {
    try {
      const get = req.method === "GET" || req.method === "HEAD";

      const job = jobs.get(c.userId) ?? null;
      const last = lasts.get(c.userId) ?? null;
      // E21: a hidden section's routes answer 404, so a modified page can't use them either.
      const section = routeSection(req.method, url.pathname, url.searchParams);
      if (section && !sectionVisible(section)) return json(res, 404, TURNED_OFF);
      if (get && url.pathname === "/api/config/public") {
        // E36: without its store (MongoDB) the LinkedIn workspace is off whatever the file says.
        const pf = publicFeatures();
        return json(res, 200, deps.linkedin ? pf : { ...pf, sections: { ...pf.sections, linkedin: false } });
      }
      if (get && url.pathname === "/api/state") {
        if (!deps.users) void syncOnce(c.userId, c.store);
        const state = dashboardState(c.store, c.env, now(), url.searchParams.get("date") ?? undefined);
        // App keys are the owner's: other users see only their own (E14).
        // A user sees only the keys they saved, never the app's shared ones (S14.9).
        // With users (login on), everyone sees only the keys they saved, the owner too (E16); without, the .env keys.
        const secrets = deps.users ? { ...state.secrets, keys: state.secrets.keys.filter((k) => c.own.includes(k.name)) } : state.secrets;
        const ownOauth = c.own.includes("YT_CLIENT_ID") && c.own.includes("YT_CLIENT_SECRET");
        const shared = hasSharedYouTube(deps.env);
        const google = { own: { oauth: ownOauth, apiKey: c.own.includes("YT_API_KEY") }, redirectUri: connect.redirect(), shared, using: ownOauth ? ("own" as const) : shared ? ("shared" as const) : null };
        const ai = { ...state.ai, missing: aiMissing(c) };
        const place = line.findIndex((w) => w.c.userId === c.userId);
        const w = line[place];
        const waiting = w ? { cmd: w.cmd, place: place + 1, since: w.since, ...(w.topic ? { topic: w.topic } : {}) } : null;
        const rest = { ...state, secrets, google, ai, job, last, waiting, dailyVideos: quotaOf(c) };
        return void Promise.all([
          youtubeStatus(c).catch((): YouTubeStatus => "reconnect"),
          sectionVisible("instagramConnection") ? instagramStatus(c) : Promise.resolve(null),
        ]).then(([status, instagram]) => json(res, 200, { ...rest, youtube: { status }, instagram }));
      }
      if (req.method === "POST" && url.pathname === "/api/queue/cancel") {
        // E17: take this user's waiting video out of the line (a video already being made isn't stopped here).
        const i = line.findIndex((w) => w.c.userId === c.userId);
        if (i < 0) return json(res, 400, { error: "You have no video waiting" });
        line.splice(i, 1);
        return json(res, 200, { message: "Removed from the line" });
      }
      if (get && url.pathname === "/api/drafts") {
        // Video drafts page: one month of finished videos. No month: this month, or the latest month with videos.
        const asked = url.searchParams.get("month") ?? "";
        if (asked && !/^\d{4}-(0[1-9]|1[0-2])$/.test(asked)) return json(res, 400, { error: "month must look like 2026-12" });
        const items = draftsOf(c.store.allRuns().map((id) => c.store.runState(id)));
        const thisMonth = localDate(now()).slice(0, 7);
        const latest = items.at(-1)?.date.slice(0, 7);
        const month = asked || (items.some((d) => d.date.startsWith(thisMonth)) || !latest ? thisMonth : latest);
        return json(res, 200, draftsMonth(items, month));
      }
      if (get && url.pathname === "/api/templates") {
        // E23: the channel categories and video templates (config/templates.yml), with this user's choice.
        if (!sectionVisible("videoSettings")) return json(res, 404, TURNED_OFF);
        return json(res, 200, templatesList(c.store.cfg().template));
      }
      if (get && url.pathname === "/api/videos") {
        // E25: every video this user started, each with its own progress (one run file each); polled by Video drafts.
        const mine = jobs.get(c.userId);
        const active = (!!mine && HEAVY.has(mine.cmd)) || !!liveLock(c.store.dataDir);
        const at = line.findIndex((w) => w.c.userId === c.userId);
        const w = line[at];
        const queued = w && HEAVY.has(w.cmd) ? { place: at + 1, since: w.since, ...(w.topic ? { topic: w.topic } : {}) } : null;
        const videos = videoList(c.store.allRuns().map((id) => c.store.runState(id)), { active, now: now(), queued });
        return json(res, 200, { videos, counts: videoCounts(videos) });
      }
      if (url.pathname.startsWith("/api/download/")) return void downloadRoutes(c, req, res, url).catch(fail500(res));
      if (get && url.pathname === "/api/app/rules") return json(res, 200, rules()); // E45 (#160)
      const offModels = () => modelsOff(deps.users ? deps.users.ownerStoreDir : c.store.dataDir).off;
      if (url.pathname === "/api/app/models") {
        // E58 S58.6: a pick is written to the user's own settings; an owner's override still wins (cfg() applies it).
        const read = () => {
          const cfg = c.store.cfg();
          const provider = cfg.llm.provider;
          const writer = `${provider}/${provider === "openai" ? cfg.llm.openaiModel : provider === "gemini" ? cfg.llm.geminiModel : cfg.models.text}`;
          const voice = `${cfg.video.engine}/${cfg.video.engine === "fish" ? cfg.video.fishModel : pick("voice", cfg.video.engine, undefined).model}`;
          const code = appSettings(cfg, "en").postLanguage;
          return appModels(features(), c.env, { writer, voice }, { code, name: POST_LANGUAGES.find(([x]) => x === code)?.[1] ?? "that language" }, offModels());
        };
        if (get) return json(res, 200, read());
        if (req.method !== "POST") return json(res, 404, { error: "not found" });
        return void readBody(req)
          .then(async (body) => {
            const now = read();
            const writer = now.writers.find((m) => m.id === body.writer)?.id;
            const voice = now.voices.find((m) => m.id === body.voice)?.id;
            if ((body.writer && !writer) || (body.voice && !voice)) return json(res, 400, { error: "That model is not offered" });
            await c.store.updateConfig((raw) => {
              if (writer) {
                const [provider, model] = writer.split(/\/(.*)/) as [string, string];
                const llm = raw.llm as Record<string, unknown> | undefined;
                raw.llm = Object.assign({ openaiModel: DEFAULT_OPENAI_MODEL }, llm, { provider }, provider === "openai" ? { openaiModel: model } : provider === "gemini" ? { geminiModel: model } : {});
                if (provider === "claude") raw.models = { ...(raw.models as object), text: model };
              }
              if (voice) {
                const [engine, model] = voice.split(/\/(.*)/) as [string, string];
                raw.video = { ...(raw.video as object), engine, ...(engine === "fish" ? { fishModel: model } : {}) };
              }
            });
            json(res, 200, read());
          })
          .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (url.pathname === "/api/app/settings") {
        // E45 (#159): a save keeps only what was sent; the rest stays a default.
        const lang = url.searchParams.get("lang");
        if (get) return json(res, 200, settingsView(c.store.cfg(), lang));
        if (req.method !== "POST") return json(res, 404, { error: "not found" });
        return void readBody(req)
          .then(async (body) => {
            const input = appSettingsInputSchema.safeParse(body);
            if (!input.success) return json(res, 400, { error: input.error.issues[0]?.message ?? "bad settings" });
            const was = appSettings(c.store.cfg(), "en").timeZone;
            const cfg = await c.store.updateConfig((raw) => void (raw.app = { ...(raw.app as object), ...input.data }));
            const to = input.data.timeZone;
            if (to && to !== "auto" && to !== was) {
              // #247: scheduled posts keep their moment.
              const store = deps.posts ?? filePosts(c.store.dataDir);
              for (const post of await store.list<AppPost>(c.userId, "posts")) {
                const next = post.deletedAt ? null : rezone(post, was === "auto" ? "UTC" : was, to);
                if (next) await store.put<AppPost>(c.userId, "posts", { ...post, ...next }, post.version);
              }
            }
            return json(res, 200, settingsView(cfg, lang));
          })
          .catch(fail500(res));
      }
      if (get && url.pathname === "/api/app/accounts") return void appAccounts(c).then((accounts) => json(res, 200, { accounts }), fail500(res));
      // E50 (#187): where the story's video is. Once it is made, its draft becomes "Needs your check".
      if (get && url.pathname === "/api/app/video") {
        const store = deps.posts ?? filePosts(c.store.dataDir);
        return void (async () => {
          const set = await store.get<IdeaSet>(c.userId, "sets", url.searchParams.get("set") ?? "");
          if (!set || set.deletedAt || !set.videoAsked) return json(res, 404, { error: "not found" });
          json(res, 200, await settleVideo(c, store, set));
        })().catch(fail500(res));
      }
      // E25 S25.4: finished and stopped videos, for the notice; looked at from any screen, so left ones are settled here.
      if (get && url.pathname === "/api/app/notices") {
        const store = deps.posts ?? filePosts(c.store.dataDir);
        return void (async () => {
          const videos = async () => (await store.list<AppPost>(c.userId, "posts")).filter((p) => p.kind === "video" && p.setId && !p.deletedAt);
          for (const p of await videos()) {
            if (p.detail !== "making") continue;
            const set = await store.get<IdeaSet>(c.userId, "sets", p.setId!);
            if (set && !set.deletedAt && set.videoAsked) await settleVideo(c, store, set);
          }
          const recent = new Date(now().getTime() - 7 * 86_400_000).toISOString();
          const items: VideoNotice[] = (await videos())
            .filter((p) => (p.detail === "check" || p.detail === "stopped") && p.updatedAt >= recent)
            .map((p) => ({ id: p.id, setId: p.setId!, title: p.title, ready: p.detail === "check" }));
          json(res, 200, { items });
        })().catch(fail500(res));
      }
      // E25 S25.4: cancel a video in line or being made. The use comes back and the story can be changed.
      if (req.method === "POST" && url.pathname === "/api/app/sets/video/cancel") {
        return void readBody(req)
          .then(async (body) => {
            const store = deps.posts ?? filePosts(c.store.dataDir);
            const set = await store.get<IdeaSet>(c.userId, "sets", String(body.id ?? ""));
            if (!set || set.deletedAt || !set.videoAsked) return json(res, 404, { error: "not found" });
            const videoOf = async () => (await store.list<AppPost>(c.userId, "posts")).find((p) => p.setId === set.id && p.kind === "video" && !p.deletedAt);
            if ((await videoOf())?.detail !== "making") return json(res, 409, { error: "The video is not being made" });
            const runNow = () => runOfStory(set, c.store.allRuns().map((id) => c.store.runState(id)));
            const made = (run: RunData | null) => !!(run?.render as { mp4?: string } | undefined)?.mp4;
            const run = runNow();
            if (made(run)) return json(res, 409, { error: "Your video is already made" });
            const at = line.findIndex((w) => w.c.userId === c.userId && isStoryJob(w.args, set, run));
            const job = jobs.get(c.userId);
            if (at >= 0) line.splice(at, 1);
            else if (job && isStoryJob(job.args, set, run)) {
              const gone = new Promise<void>((done) => job.child.once("exit", () => done()));
              killTree(job.child);
              await Promise.race([gone, new Promise<void>((done) => setTimeout(done, 5000).unref())]);
            } else if (liveLock(c.store.dataDir)) return json(res, 409, { error: "This video cannot be cancelled right now. Try again in a few minutes." });
            // Read again: the job may have written the run before it stopped.
            const id = runNow()?.date;
            if (id) {
              const stopped = c.store.runState(id);
              stopped.cancelled = true;
              stopped.current = null;
              delete stopped.running;
              stopped.save();
            }
            const stamp = now().toISOString();
            const { videoAsked: _gone, ...rest } = set;
            await store.put<IdeaSet>(c.userId, "sets", { ...rest, updatedAt: stamp, version: set.version + 1 }, set.version);
            const video = await videoOf();
            if (video) await store.put<AppPost>(c.userId, "posts", { ...video, deletedAt: stamp, updatedAt: stamp, version: video.version + 1 }, video.version);
            await release(store, c.userId, monthOf(now(), appZone(c)), now(), { videos: [set.id] });
            json(res, 200, { message: "Video cancelled. It did not use up a video." });
          })
          .catch(fail500(res));
      }
      // E50 S50.5 (#191): a stopped video goes on from the part that failed, or goes back to the story.
      if (req.method === "POST" && (url.pathname === "/api/app/sets/video/again" || url.pathname === "/api/app/sets/video/change")) {
        return void readBody(req)
          .then(async (body) => {
            const store = deps.posts ?? filePosts(c.store.dataDir);
            const set = await store.get<IdeaSet>(c.userId, "sets", String(body.id ?? ""));
            if (!set || set.deletedAt || !set.videoAsked) return json(res, 404, { error: "not found" });
            const video = (await store.list<AppPost>(c.userId, "posts")).find((p) => p.setId === set.id && p.kind === "video" && !p.deletedAt);
            if (video?.detail !== "stopped") return json(res, 409, { error: "The video is not stopped" });
            const at = now().toISOString();
            const putVideo = (more: object) => store.put<AppPost>(c.userId, "posts", { ...video, ...more, updatedAt: at, version: video.version + 1 }, video.version);
            if (url.pathname.endsWith("/change")) {
              const { videoAsked: _gone, ...rest } = set;
              if (!(await store.put<IdeaSet>(c.userId, "sets", { ...rest, updatedAt: at, version: set.version + 1 }, set.version))) return json(res, 409, { error: "Try again" });
              await putVideo({ deletedAt: at });
              return json(res, 200, { message: "Change the story, then say yes again" });
            }
            const run = runOfStory(set, c.store.allRuns().map((id) => c.store.runState(id)));
            if (!run) return json(res, 409, { error: "This video cannot go on. Change the story and say yes again." });
            const month = monthOf(now(), appZone(c));
            await claim(store, c.userId, limitsFrom(c.env), month, now(), { videos: [set.id] });
            const r = start(c, "run", ["run", "--run", run.date], video.title);
            if (!r.ok) {
              await release(store, c.userId, month, now(), { videos: [set.id] });
              return json(res, 409, { error: "Another video is being made: wait for it to finish" });
            }
            await putVideo({ detail: "making" });
            return json(res, 200, { message: "Your video is being made" });
          })
          .catch((e: unknown) => (e instanceof PostRefused ? json(res, e.status, { error: e.message }) : fail500(res)(e)));
      }
      // E48 (#179): the user said yes to the story: one video from exactly those lines, never a second one.
      if (req.method === "POST" && url.pathname === "/api/app/sets/video") {
        return void readBody(req)
          .then(async (body) => {
            const store = deps.posts ?? filePosts(c.store.dataDir);
            const set = await store.get<IdeaSet>(c.userId, "sets", String(body.id ?? ""));
            if (!set || set.deletedAt || !set.story) return json(res, 404, { error: "not found" });
            const done = () => json(res, 200, { message: "Your video is being made" });
            if (set.videoAsked) return done();
            const brand = appSettings(c.store.cfg(), "en");
            const language = brand.postLanguage === "en" ? "english" : brand.postLanguage === "hinglish" ? "hinglish" : null;
            if (!language) return json(res, 400, { error: "For now we make videos in English and Hinglish. Leave the video out, or change the language in Settings." });
            const text = cleanScriptText(set.story.lines.map((l) => l.text).join("\n"));
            const problem = lengthProblem(checkOwnScript(text, c.store.cfg().script.wordsPerSecond[language]));
            if (problem) return json(res, 400, { error: problem });
            if (!c.store.cfg().channel.trim()) return json(res, 400, { error: "Connect YouTube first (Profile → Connect YouTube), so videos are made for your channel" });
            if (aiMissing(c)) return json(res, 400, { error: aiMissing(c) });
            const over = quotaExceeded(quotaOf(c));
            if (over) return json(res, 429, over);
            const noRoom = uploadRoom(c);
            if (noRoom) return json(res, 429, { error: noRoom });
            const at = now().toISOString();
            const month = monthOf(now(), brand.timeZone === "auto" ? "UTC" : brand.timeZone);
            const usual = videoDefaults(brand.video);
            const theme = VIDEO_THEMES.find((t) => t === body.theme) ?? usual.theme;
            const captions = CAPTION_STYLE_IDS.find((x) => x === body.captions) ?? usual.captions;
            const layout = body.shape === "desktop" ? "desktop" : body.shape === "reel" ? "reel" : usual.layout;
            const editing = EDIT_STYLE_IDS.find((x) => x === body.editing) ?? usual.editing;
            const mark = { ...set, videoShape: layout, videoStyle: editing, videoAsked: at, videoTheme: theme, videoCaptions: captions, updatedAt: at, version: set.version + 1 };
            // The version check: of two quick presses, only one gets past here.
            if (!(await store.put<IdeaSet>(c.userId, "sets", mark, set.version))) return done();
            const undo = () => store.put<IdeaSet>(c.userId, "sets", { ...set, version: mark.version + 1 }, mark.version);
            try {
              await claim(store, c.userId, limitsFrom(c.env), month, now(), { videos: [set.id] });
            } catch (e) {
              await undo();
              throw e;
            }
            const title = (set.idea || set.sources[0]?.name || "My video").replace(/\s+/g, " ").slice(0, 80);
            const r = start(c, "run", ["run", "--new", "--layout", layout, "--own-script", JSON.stringify({ text, title, language, theme, captions, editing }), ...(set.videoTemplate && !templateProblem(set.videoTemplate) ? ["--template", set.videoTemplate] : [])], title);
            if (!r.ok) {
              await release(store, c.userId, month, now(), { videos: [set.id] });
              await undo();
              return json(res, 409, { error: r.running === "another video" ? r.error : `${r.running} is still running: wait for it to finish` });
            }
            const post = newPost(postCreateSchema.parse({ kind: "video", setId: set.id, title, platforms: usual.platforms, aiLabel: true }), now());
            await store.put<AppPost>(c.userId, "posts", { ...post, status: "draft", detail: "making", version: 1 }, 0);
            return done();
          })
          .catch((e: unknown) => (e instanceof PostRefused ? json(res, e.status, { error: e.message }) : fail500(res)(e)));
      }
      if (url.pathname.startsWith("/api/app/")) {
        const appAsk: typeof realAsk =
          deps.ask ??
          ((p, sch, o) => {
            const llm = c.store.cfg().llm;
            const model = llm.provider === "openai" ? llm.openaiModel : llm.provider === "gemini" ? llm.geminiModel : c.store.cfg().models.text;
            // E60: a model the owner turned off is not used any more: the site's own choice applies.
            const off = offModels().includes(`${llm.provider}/${model}`);
            return withCost({ user: c.userId }, () => realAsk(p, sch, { ...o, env: c.env, ...(off ? {} : { llm, ...(llm.provider === "claude" ? { model: o?.model ?? model } : {}) }) }));
          });
        const t = features().audio.transcribe;
        const apiKey = c.env[t.apiKeyEnv]?.trim();
        const hear = apiKey
          ? async (wav: Uint8Array) => {
              const dir = await mkdtemp(join(tmpdir(), "speech-"));
              try {
                const file = join(dir, "speech.wav");
                await writeFile(file, wav, { mode: 0o600 });
                return (await transcribe(file, { apiKey, model: t.model, language: "auto", ...(deps.fetch ? { fetchImpl: deps.fetch } : {}) })).text;
              } finally {
                await rm(dir, { recursive: true, force: true });
              }
            }
          : null;
        const pc = { reach: async () => {
          const all = await appAccounts(c);
          const of = (...states: AppAccount["state"][]) => new Set(all.filter((a) => states.includes(a.state)).map((a) => a.platform));
          return { connected: of("connected", "unchecked"), hand: of("soon") };
        }, cardDir: join(c.store.dataDir, "cards"), drawCard: deps.drawCard ?? drawCard(deps.root), brandName: appSettings(c.store.cfg(), "en").name, brand: appSettings(c.store.cfg(), "en"), jobs: appJobs, limits: limitsFrom(c.env), plan: planOf(c.env), timeZone: appSettings(c.store.cfg(), "en").timeZone, speech: hear, readAudio: (r: IncomingMessage) => readAudio(r, 4_000_000), userId: c.userId, store: deps.posts ?? filePosts(c.store.dataDir), now, json, readBody, ask: appAsk, ...(deps.getPage ? { getPage: deps.getPage } : {}) };
        return void postsRoutes(pc, req, res, url)
          .then((done) => done || json(res, 404, { error: "not found" }))
          .catch(fail500(res));
      }
      if (url.pathname.startsWith("/api/linkedin/")) {
        // E36: the LinkedIn workspace, only with its store (MongoDB).
        const li = deps.linkedin;
        if (!li) return void (req.resume(), json(res, 404, TURNED_OFF));
        const ask: typeof realAsk = deps.ask ?? ((p, sch, o) => realAsk(p, sch, { ...o, env: c.env, llm: c.store.cfg().llm }));
        const draw = (deps.draw ?? drawFor)(c.env);
        // E44: every save records the status change; a draft left "drafting" by a stopped process reads as failed.
        const lc = { userId: c.userId, dataDir: c.store.dataDir, cfg: () => c.store.cfg(), store: trackedLinkedIn(li, now), ask, root: deps.root, now, json, readBody, draw };
        return void linkedinRoutes(lc, req, res, url)
          .then((done) => done || json(res, 404, { error: "not found" }))
          .catch(fail500(res));
      }
      if ((get && url.pathname === "/api/retry/plan") || (req.method === "POST" && url.pathname === "/api/retry")) {
        // E33 (issue #45): a failed video goes on from the step it stopped at, reusing every finished step whose
        // saved files are still there (checked); or redo from a finished step; or start over. Never a new video (quota).
        const id = url.searchParams.get("run") ?? "";
        if (!c.store.allRuns().includes(id)) return json(res, 404, { error: "No such video" });
        const mode = (url.searchParams.get("mode") ?? "resume") as RetryMode;
        if (!["resume", "from", "restart"].includes(mode)) return json(res, 400, { error: "mode is resume, from or restart" });
        const run = c.store.runState(id);
        const making = makingOf(run);
        const step = url.searchParams.get("step") ?? undefined;
        if (mode === "from" && (!step || !making.includes(step) || !run.done.includes(step)))
          return json(res, 400, { error: `Pick a finished step to redo from: ${making.filter((s) => run.done.includes(s)).join(", ") || "none yet"}` });
        if ((run.render as { mp4?: string } | undefined)?.mp4) return json(res, 400, { error: "This video is already made: edit it from its draft instead" });
        return void retryPlan(c, run, making, mode, step)
          .then((plan) => {
            const preview = previewOf(plan, mode);
            if (get) return json(res, 200, preview);
            if (jobs.get(c.userId) || line.some((w) => w.c.userId === c.userId) || liveLock(c.store.dataDir)) return json(res, 409, { error: "Already running: wait for your current video to finish" });
            if (plan.retries >= plan.maxRetries)
              return json(res, 429, { error: `This video was retried ${plan.retries} times already. Start a new video, or contact support if it keeps failing at ${preview.fromLabel ?? "the same step"}.` });
            if (!plan.from) return json(res, 400, { error: "Nothing is left to make for this video" });
            if (aiMissing(c)) return json(res, 400, { error: aiMissing(c) });
            const fresh = c.store.runState(id);
            applyRetry(fresh, plan, mode, now().toISOString());
            const what =
              mode === "restart" ? "Starting over from the beginning" : `Retrying from ${preview.fromLabel}${preview.reused.length ? ` (reusing ${preview.reused.join(", ")})` : ""}`;
            fresh.note(`retry: ${what.toLowerCase()}${preview.missing.length ? `; redoing ${preview.missing.join(", ")}: its saved files were missing` : ""}${plan.legacy && mode === "resume" ? "; made before checkpoints, so its finished steps are reused as they are" : ""}`);
            fresh.save();
            for (const s of plan.missing) trackEvent("CheckpointMissing", { userId: c.userId, runId: id, node: s });
            trackEvent("WorkflowResumed", { userId: c.userId, runId: id, fromNode: plan.from, reusedNodes: plan.reused.length, attempt: plan.retries + 1, mode, legacy: plan.legacy });
            const r = start(c, "run", ["run", "--run", id]);
            if (r.ok && r.queued) return json(res, 202, { message: `${what}. Waiting in line (${ordinal(r.queued)}): it goes on by itself`, queued: r.queued });
            return r.ok ? json(res, 202, { message: what }) : json(res, 409, { error: r.error });
          })
          .catch(fail500(res));
      }
      if (req.method === "POST" && url.pathname === "/api/gadget/image") {
        // E38 (issue #89): one product image for a 3D Gadget Showcase (the raw file as the body), saved in the user's
        // own folder (never /media). Checked by type and magic bytes; its id goes in Create's gadget.images.
        const type = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
        const ext = IMAGE_TYPES[type];
        if (!ext) return json(res, 415, { error: "Send a PNG, JPEG or WebP image" });
        if (Number(req.headers["content-length"] ?? 0) > MAX_IMAGE_BYTES) return json(res, 413, { error: "Keep each image under 8 MB" });
        return void readBytes(req, MAX_IMAGE_BYTES)
          .then((bytes) => {
            if (!imageMagic(bytes, ext)) return json(res, 415, { error: "That file isn't the image type it says it is" });
            const dir = join(c.store.dataDir, "gadget");
            mkdirSync(dir, { recursive: true });
            const id = `${randomBytes(8).toString("hex")}.${ext}`;
            writeFileSync(join(dir, id), bytes);
            return json(res, 201, { id } satisfies GadgetImageResult);
          })
          .catch((e: unknown) => json(res, 413, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/specs/review") {
        // E38: the creator approves the specs to feature (4–8, edited, reordered or typed by them); the video goes on.
        const id = url.searchParams.get("run") ?? "";
        if (!c.store.allRuns().includes(id)) return json(res, 404, { error: "No such video" });
        return void readBody(req)
          .then((body) => {
            const run = c.store.runState(id);
            const g = gadgetOf(run);
            if (!g || g.review?.status !== "waiting") return json(res, 400, { error: "This video isn't waiting for a spec review" });
            const bad = featuredProblem(body.featured);
            if (bad) return json(res, 400, { error: bad });
            const featured = (body.featured as unknown[]).map((s) => featuredSpecSchema.parse(s));
            run.gadget = { ...g, featured, review: { status: "approved", at: now().toISOString() } };
            run.note(`specreview: ${featured.length} specs approved by you (${featured.map((s) => s.name).join(", ")})`);
            run.save();
            const r = start(c, "run", ["run", "--run", id]);
            if (r.ok && r.queued) return json(res, 202, { message: `Approved. Waiting in line (${ordinal(r.queued)}): it goes on by itself`, queued: r.queued });
            return r.ok ? json(res, 202, { message: `Approved ${featured.length} specs: writing the script` }) : json(res, 409, { error: r.error });
          })
          .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/review") {
        // E28: the creator approves the script (as written or edited); the video is then made from it. An edited
        // script is fact-checked and safety-checked again first.
        const id = url.searchParams.get("run") ?? "";
        if (!c.store.allRuns().includes(id)) return json(res, 404, { error: "No such video" });
        return void readBody(req)
          .then((body) => {
            const run = c.store.runState(id);
            if (reviewOf(run)?.status !== "waiting") return json(res, 400, { error: "This video isn't waiting for a script review" });
            const script = run.script as { lines?: string[]; words?: number } | undefined;
            const before = script?.lines ?? [];
            const lines = body.lines === undefined ? before : body.lines;
            if (!Array.isArray(lines) || lines.length < 1 || lines.length > 40 || lines.some((l) => typeof l !== "string" || !l.trim() || l.length > 300))
              return json(res, 400, { error: "Send 1 to 40 lines, none empty or over 300 characters" });
            const after = (lines as string[]).map((l) => l.trim().replace(/\s+/g, " "));
            const pct = editedPct(before, after);
            const changed = pct > 0 || after.length !== before.length;
            if (changed) {
              run.script = { ...script, lines: after, words: after.join(" ").split(/\s+/).filter(Boolean).length };
              run.done = run.done.filter((d) => d !== "factcheck" && d !== "safety"); // checked again on the new words
            }
            run.review = { status: "approved", at: now().toISOString(), editedPct: pct };
            trackEvent("ScriptReviewed", { userId: c.userId, runId: id, editedPct: pct });
            const saved = run.safety as SavedSafety | undefined;
            if (saved && !changed) run.safety = rescore(saved, { angle: typeof run.angle === "string" && !!run.angle, reviewed: true, editedPct: pct });
            run.note(`review: approved by you${changed ? ` (${pct}% changed: fact-checking it again)` : ""}`);
            run.save();
            const r = start(c, "run", ["run", "--run", id]);
            if (r.ok && r.queued) return json(res, 202, { message: `Approved. Waiting in line (${ordinal(r.queued)}): it goes on by itself`, queued: r.queued });
            return r.ok ? json(res, 202, { message: changed ? "Approved with your changes: fact-checking them, then making the video" : "Approved: making the video" }) : json(res, 409, { error: r.error });
          })
          .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (get && url.pathname === "/api/health") {
        // E28: Channel health, from this user's run files (guidance only).
        const runs = c.store.allRuns().map((id) => c.store.runState(id));
        const rows = runs
          .filter((r) => r.script || r.safety)
          .map((r) => ({ startedAt: startOf(r), safety: safetyView(r), angle: typeof r.angle === "string" && !!r.angle, reviewed: reviewOf(r)?.status === "approved" }));
        const cfg = c.store.cfg();
        return json(res, 200, channelHealth(rows, now(), 30, cfg.ops.mode === "scheduled" ? cfg.ops.maxPerDay : 1));
      }
      if (get && url.pathname === "/api/log") {
        // The live terminal: the dashboard's job, else the scheduled autorun, else the last thing that ran.
        const auto = job ? null : liveLock(c.store.dataDir);
        const src = job
          ? { file: job.log, live: true, title: job.topic ? `${job.cmd} · ${job.topic}` : job.cmd, started: job.started }
          : auto
            ? { file: auto.log || autorunLog(c.store.dataDir, auto.date), live: true, title: `autorun · ${auto.date}`, started: auto.started }
            : last
              ? { file: last.log, live: false, title: `${last.cmd} ${last.code === 0 ? "finished" : `stopped (exit ${last.code})`}`, started: last.ended }
              : latestLog(join(c.store.dataDir, "logs"));
        if (!src) return json(res, 200, { text: "", next: 0, live: false, source: "", title: "nothing has run yet" });
        const since = Math.max(0, Number.parseInt(url.searchParams.get("since") ?? "0", 10) || 0);
        const source = basename(src.file);
        const asked = url.searchParams.get("source");
        const r = readLogFrom(src.file, asked === source ? since : 0);
        return json(res, 200, { ...r, reset: r.reset || asked !== source, live: src.live, source, title: src.title, started: src.started });
      }
      if (get && url.pathname === "/media") return media(c, req, res, url.searchParams.get("p") ?? "");
      if (get && url.pathname === "/api/instagram/connect") {
        // Connect Instagram (#124): off to Instagram; it comes back to /api/instagram/callback.
        let to: string;
        try {
          to = igConnect.start(c.userId);
        } catch (e) {
          to = `/dashboard/profile?instagram=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
        }
        res.writeHead(302, { location: to, "cache-control": "no-store", ...fromCookie(req, url) });
        return void res.end();
      }
      const linked = /^\/api\/(linkedin-account|x)\/(connect|disconnect)$/.exec(url.pathname);
      if (linked) {
        const platform: Social = linked[1] === "x" ? "x" : "linkedin";
        if (get && linked[2] === "connect") {
          let to: string;
          try {
            to = social.start(c.userId, platform);
          } catch {
            to = `/dashboard/accounts?notconnected=${platform}`;
          }
          res.writeHead(302, { location: to, "cache-control": "no-store", ...fromCookie(req, url) });
          return void res.end();
        }
        if (req.method === "POST" && linked[2] === "disconnect") {
          return void social
            .disconnect(platform, users?.social(c.userId, platform) ?? null)
            .then(() => detach(c, platform))
            .then(() => json(res, 200, { message: "Disconnected" }))
            .catch(fail500(res));
        }
      }
      if (get && url.pathname === "/api/youtube/connect") {
        // Connect YouTube (E14): off to Google; it comes back to /api/youtube/callback.
        let to: string;
        try {
          to = connect.start(c.userId, c.store.dataDir, c.env);
        } catch (e) {
          to = `/dashboard/profile?youtube=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
        }
        res.writeHead(302, { location: to, "cache-control": "no-store", ...fromCookie(req, url) });
        return void res.end();
      }
      if (req.method === "POST" && url.pathname === "/api/instagram/publish") {
        // #126: publish (or retry) one video to Instagram now. Approve (#128) starts the same thing.
        const ep = url.searchParams.get("ep") ?? "";
        if (!/^e\d{2,}$/.test(ep)) return json(res, 400, { error: "ep must look like e01" });
        return void publishInstagramFor(c, ep)
          .then((r) => (r.ok ? json(res, 200, { message: r.state.status === "published" ? `Published to Instagram${r.state.permalink ? `: ${r.state.permalink}` : ""}` : r.state.error ?? "Instagram didn't publish it" }) : json(res, 409, { error: r.error })))
          .catch((e: unknown) => json(res, 500, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/instagram/disconnect") {
        // #125: forgets the token: no Instagram publish runs for this user afterwards.
        return void disconnectInstagram(users?.instagram(c.userId) ?? null)
          .then(() => detach(c, "instagram"))
          .then(() => {
            igCache.delete(c.userId);
            trackEvent("InstagramDisconnected", { userId: c.userId, platform: "instagram" });
            return json(res, 200, { message: "Instagram disconnected: your account stays on Instagram, but videos stop going there" });
          })
          .catch((e: unknown) => json(res, 500, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/account/delete") {
        // S19.11: the user deletes their own account and everything kept for it (Google's 7-day rule, without emailing us).
        if (!deps.users) return json(res, 400, { error: "There are no accounts here: login is off" });
        if (c.owner) return json(res, 403, { error: "The owner's account can't be deleted here" });
        if (jobs.has(c.userId) || line.some((w) => w.c.userId === c.userId)) return json(res, 409, { error: "A video of yours is being made or waiting: cancel it or wait for it, then delete your profile" });
        return void readBody(req)
          .then(async (body) => {
            if (body.confirm !== "DELETE") return json(res, 400, { error: 'Type DELETE to confirm' });
            await deleteAccount(c);
            await deps.auth?.logout(sessionCookie(req.headers.cookie)).catch(() => {}); // this session too, wherever sessions live
            secLog("account.deleted", { ip: clientIp(req, trustCf), email: maskEmail(c.email) });
            res.setHeader("set-cookie", setCookie("", 0, String(req.headers.origin ?? "").startsWith("https://")));
            return json(res, 200, { message: "Your profile and everything kept for it are deleted" });
          })
          .catch((e: unknown) => json(res, 500, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/youtube/disconnect") {
        return void dropYouTube(c)
          .then(() => detach(c, "youtube"))
          .then(() => json(res, 200, { message: "YouTube disconnected: your channel details and video results from YouTube are deleted" }))
          .catch((e: unknown) => json(res, 500, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/connections/keys") {
        // E16: a user's own keys (YouTube app, Claude, OpenAI, Telegram, Google voice), saved encrypted; null removes one. A YouTube token
        // only refreshes with the client that issued it, so a new or removed OAuth client disconnects YouTube.
        if (!deps.users) return json(res, 400, { error: "Login is off: this dashboard's keys are in backend/.env" });
        return void readBody(req)
          .then(async (body) => {
            const raw = body.values;
            if (!raw || typeof raw !== "object" || Array.isArray(raw)) return json(res, 400, { error: "Send { values: { NAME: value or null } }" });
            const values: [UserSecretName, string | null][] = [];
            for (const [n, v] of Object.entries(raw as Record<string, unknown>)) {
              if (!(USER_SECRET_NAMES as readonly string[]).includes(n)) return json(res, 400, { error: `"${n}" isn't a key you can save here` });
              if (!sectionVisible(keySection(n))) return json(res, 404, TURNED_OFF);
              if (v !== null && typeof v !== "string") return json(res, 400, { error: `${n}: a text value, or null to remove it` });
              values.push([n as UserSecretName, v === null ? null : v.trim() || null]);
            }
            if (!values.length) return json(res, 400, { error: "Nothing to save" });
            const has = (n: UserSecretName) => values.find(([k]) => k === n);
            const [id, secret] = [has("YT_CLIENT_ID"), has("YT_CLIENT_SECRET")];
            if ((id || secret) && (!id || !secret || (id[1] === null) !== (secret[1] === null))) return json(res, 400, { error: "The client ID and client secret go together: paste both (or remove both)" });
            const clientChanges = !!id;
            const hadToken = hasToken(c.store.dataDir, c.env);
            const bad = await saveKeys(c, values);
            if (bad) return json(res, 400, { error: bad });
            if (clientChanges && hadToken) await dropYouTube(c);
            const removed = values.every(([, v]) => v === null);
            const again = clientChanges && hadToken ? ": connect YouTube again with your app" : "";
            return json(res, 200, { message: `${removed ? "Removed" : "Saved"}${again}` });
          })
          .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/cmd") {
        const cmd = url.searchParams.get("c") ?? "";
        if (!(COMMANDS as readonly string[]).includes(cmd)) return json(res, 400, { error: `unknown command "${cmd}"` });
        // The CLI's YouTube login opens a browser on the server: the owner's. Everyone else uses Connect YouTube.
        if (cmd === "login" && !c.owner) return json(res, 403, { error: "Use Connect YouTube on your Profile page" });
        if (HEAVY.has(cmd) && !c.store.cfg().channel.trim()) return json(res, 400, { error: "Connect YouTube first (Profile → Connect YouTube), so videos are made for your channel" });
        if (HEAVY.has(cmd) && aiMissing(c)) return json(res, 400, { error: aiMissing(c) });
        const r = start(c, cmd);
        return r.ok ? json(res, 202, { started: cmd, ...(r.queued ? { queued: r.queued } : {}) }) : json(res, 409, { error: r.error });
      }
      if (req.method === "POST" && url.pathname === "/api/generate") {
        // Make a video now: the owner's prompt as the topic, or the AI's pick. The prompt is one argv item (no shell).
        return void readBody(req)
          .then((body) => {
            const prompt = typeof body.prompt === "string" ? body.prompt.trim().replace(/\s+/g, " ") : "";
            if (prompt.length > 300) return json(res, 400, { error: "Keep the prompt under 300 characters" });
            // E22: this video's layout (the toggle on Create); none = the user's default.
            if (body.layout !== undefined && !isLayoutId(body.layout)) return json(res, 400, { error: `Pick a layout: ${LAYOUT_IDS.join(" or ")}` });
            const layout = isLayoutId(body.layout) ? body.layout : undefined;
            // E23: the AI that writes this video ("Write with" on Create); none = the user's AI settings.
            const w = body.writer as { provider?: unknown; model?: unknown } | undefined;
            const writer = w === undefined ? undefined : parseWriter(`${String(w?.provider)}:${String(w?.model)}`);
            if (w !== undefined && (!writer || !featureOn("writer", writer.provider, writer.model))) return json(res, 400, { error: "Pick a writer from the list" });
            if (writer && needKey(c.env, writer.provider)) return json(res, 400, { error: needKey(c.env, writer.provider) });
            // E23: this video's template (Create → Template → Change); none = the user's default.
            if (body.template !== undefined && (typeof body.template !== "string" || templateProblem(body.template)))
              return json(res, 400, { error: typeof body.template === "string" ? templateProblem(body.template) : "Pick a template from the list" });
            const template = typeof body.template === "string" ? body.template : undefined;
            // E42 (issue #112): the creator's own script: its words are the script (no prompt, angle or gadget with it).
            let ownScript: string | undefined;
            let ownTitle: string | undefined;
            if (body.ownScript !== undefined) {
              const own = ownScriptInputSchema.safeParse(body.ownScript);
              if (!own.success) return json(res, 400, { error: `Paste your script (up to ${OWN_SCRIPT_MAX_CHARS.toLocaleString("en-US")} characters)` });
              const text = cleanScriptText(own.data.text);
              const language = own.data.language ?? detectLanguage(text);
              const problem = lengthProblem(checkOwnScript(text, c.store.cfg().script.wordsPerSecond[language]));
              if (problem) return json(res, 400, { error: problem });
              if ((template ?? c.store.cfg().template.id) === GADGET_TEMPLATE || body.gadget !== undefined) return json(res, 400, { error: "Your own script isn't used with the 3D Gadget Showcase: pick another template" });
              ownTitle = own.data.title?.trim() || undefined;
              ownScript = JSON.stringify({ text, title: ownTitle, language });
            }
            // E28: the creator's own angle; one argv item (no shell).
            const angle = typeof body.angle === "string" ? body.angle.trim().replace(/\s+/g, " ") : "";
            if (angle.length > 600) return json(res, 400, { error: "Keep your angle under 600 characters" });
            // E38: the 3D Gadget Showcase needs its gadget (name required; images from /api/gadget/image).
            const showcase = template === GADGET_TEMPLATE || (template === undefined && c.store.cfg().template.id === GADGET_TEMPLATE);
            let gadget: string | undefined;
            if (showcase || body.gadget !== undefined) {
              const g = gadgetInputSchema.safeParse(body.gadget);
              if (!g.success) return json(res, 400, { error: "Tell us the gadget: its name or model (2 to 80 characters), and up to 5 images" });
              const missing = (g.data.images ?? []).find((f) => !existsSync(join(c.store.dataDir, "gadget", f)));
              if (missing) return json(res, 400, { error: "An image didn't upload: add it again" });
              gadget = JSON.stringify(g.data);
            }
            if (!c.store.cfg().channel.trim()) return json(res, 400, { error: "Connect YouTube first (Profile → Connect YouTube), so videos are made for your channel" });
            if (!writer && aiMissing(c)) return json(res, 400, { error: aiMissing(c) });
            const over = quotaExceeded(quotaOf(c)); // E24: checked again inside the job, which is the last word
            if (over) {
              trackEvent("DailyQuotaExceeded", { userId: c.userId, used: over.used, limit: over.limit, source: "on_demand" });
              return json(res, 429, over);
            }
            const noRoom = uploadRoom(c);
            if (noRoom) return json(res, 429, { error: noRoom });
            const r = ownScript
              ? start(c, "run", ["run", "--new", "--own-script", ownScript, ...(layout ? ["--layout", layout] : []), ...(writer ? ["--writer", `${writer.provider}:${writer.model}`] : []), ...(template ? ["--template", template] : [])], ownTitle)
              : start(c, "run", ["run", "--new", ...(prompt ? ["--topic", prompt] : []), ...(layout ? ["--layout", layout] : []), ...(writer ? ["--writer", `${writer.provider}:${writer.model}`] : []), ...(template ? ["--template", template] : []), ...(angle ? ["--angle", angle] : []), ...(gadget ? ["--gadget", gadget] : [])], prompt || undefined);
            if (r.ok && r.queued) return json(res, 202, { message: `Waiting in line (${ordinal(r.queued)}): it starts by itself when the server is free`, queued: r.queued });
            return r.ok
              ? json(res, 202, { message: ownScript ? "Making your video from your script" : prompt ? `Making a video about "${prompt}"` : "Making a video on a topic the AI picks" })
              : json(res, 409, { error: r.running === "another video" ? r.error : `${r.running} is still running: wait for it to finish` });
          })
          .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (get && url.pathname === "/api/recording/limits") {
        // E32: what Recording Studio takes, shown before the upload starts.
        const l = recordingLimits(process.env);
        const transcribing = !!c.env[features().audio.transcribe.apiKeyEnv]?.trim();
        return json(res, 200, { maxMb: l.maxMb, maxMinutes: l.maxMinutes, types: Object.keys(RECORDING_TYPES), ready: transcribing } satisfies RecordingLimits);
      }
      if (req.method === "POST" && url.pathname === "/api/recording/upload") {
        // E32 (issue #16): the creator's own recording (the raw file as the body) → a new video animated over their voice.
        // Checks first (cheap), then the upload is streamed to their data folder and the `record` job takes it.
        const type = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
        const ext = RECORDING_TYPES[type];
        const p = url.searchParams;
        const lang = p.get("lang") ?? "auto";
        const layout = p.get("layout") ?? undefined;
        const style = p.get("style") ?? undefined;
        const fail = (status: number, error: string) => (req.resume(), json(res, status, { error }));
        if (!ext) return fail(400, "Upload an MP4, MOV or WebM video, or an M4A, MP3 or WAV recording");
        if (!(RECORDING_LANGUAGES as readonly string[]).includes(lang)) return fail(400, "Pick the language you speak in: English, Hindi or Auto");
        if (layout !== undefined && !isLayoutId(layout)) return fail(400, `Pick a layout: ${LAYOUT_IDS.join(" or ")}`);
        if (style !== undefined && !isEditStyleId(style)) return fail(400, "Pick an editing style from the list");
        if (!c.store.cfg().channel.trim()) return fail(400, "Connect YouTube first (Profile → Connect YouTube), so videos are made for your channel");
        if (aiMissing(c)) return fail(400, aiMissing(c) as string);
        const keyName = features().audio.transcribe.apiKeyEnv;
        if (!c.env[keyName]?.trim()) return fail(400, "Recording Studio transcribes with OpenAI: add an OpenAI API key in Set up");
        const over = quotaExceeded(quotaOf(c));
        if (over) {
          trackEvent("DailyQuotaExceeded", { userId: c.userId, used: over.used, limit: over.limit, source: "on_demand" });
          return void (req.resume(), json(res, 429, over));
        }
        const noRoom = uploadRoom(c);
        if (noRoom) return fail(429, noRoom);
        if (jobs.has(c.userId)) return fail(409, `"${jobs.get(c.userId)!.cmd}" is still running: wait for it to finish`);
        sweepIncoming(c.store.dataDir, now().getTime());
        const upload = randomBytes(8).toString("hex");
        const dir = join(c.store.dataDir, "recordings", "incoming", upload);
        const max = recordingLimits(process.env).maxMb * 1e6;
        return void saveUpload(req, join(dir, `source.${ext}`), max)
          .then((bytes) => {
            const name = projectName(p.get("name"));
            const r = start(c, "record", ["record", "--upload", upload, "--lang", lang, "--name", name, ...(layout ? ["--layout", layout] : []), ...(style ? ["--style", style] : [])], name);
            if (!r.ok) {
              rmSync(dir, { recursive: true, force: true });
              return json(res, 409, { error: r.error });
            }
            const mb = Math.round(bytes / 1e5) / 10;
            return json(res, 202, r.queued ? { message: `Uploaded (${mb} MB). Waiting in line (${ordinal(r.queued)}): it starts by itself`, queued: r.queued } : { message: `Uploaded (${mb} MB). Transcribing "${name}", then animating it` });
          })
          .catch((e: unknown) => {
            rmSync(dir, { recursive: true, force: true });
            const status = (e as { status?: number }).status ?? 400;
            if (!res.headersSent) json(res, status, { error: e instanceof Error ? e.message : String(e) });
          });
      }
      // E60 S60.2: for anyone but the owner this address does not exist.
      if (url.pathname === "/api/owner/ai") {
        if (!c.owner) return json(res, 404, { error: "not found" });
        const dir = c.store.dataDir;
        if (get) return json(res, 200, ownerAi(features(), c.env, dir));
        return void readBody(req)
          .then((body) => {
            if (STOPS.includes(String(body.stop)) && typeof body.on === "boolean") {
              setPostingStop(dir, String(body.stop), body.on);
              secLog("posting.stop", { ip: clientIp(req, trustCf), what: String(body.stop), stopped: body.on });
              return json(res, 200, ownerAi(features(), c.env, dir));
            }
            if (!ownerAi(features(), c.env, dir).models.some((m) => m.id === body.id) || typeof body.on !== "boolean") return json(res, 400, { error: "That model is not offered" });
            setModel(dir, String(body.id), body.on, c.email ?? c.userId);
            json(res, 200, ownerAi(features(), c.env, dir));
          })
          .catch(fail500(res));
      }
      if (url.pathname.startsWith("/api/admin/")) {
        // E24: the owner's admin pages: everyone else gets 403, whatever they send.
        if (!c.owner || !deps.users) return json(res, 403, { error: "Only the owner can do this" });
        const users = deps.users;
        if (get && url.pathname === "/api/admin/users") return void adminUsers().then((a) => json(res, 200, a)).catch((e: unknown) => json(res, 500, { error: String(e) }));
        if (req.method === "POST" && url.pathname === "/api/admin/quota/default") {
          return void readBody(req)
            .then(async (body) => {
              const v = body.defaultDaily;
              if (v !== null && !(Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1000)) return json(res, 400, { error: "The default is a whole number from 0 to 1000, or none" });
              const before = deps.store.cfg().quota.defaultDaily;
              await deps.store.updateConfig((raw) => void (((raw.quota ??= {}) as Record<string, unknown>).defaultDaily = v));
              await audit(c, "everyone", "defaultDaily", before ?? "default", v ?? "none");
              envs.clear(); // jobs carry the limit: every user's env is rebuilt on their next request
              return json(res, 200, { message: v === null ? "Saved: no daily limit by default" : `Saved: ${v} video${v === 1 ? "" : "s"} a day by default` });
            })
            .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
        }
        if (req.method === "POST" && url.pathname === "/api/admin/overrides") {
          // E37 (issue #84): one user's audio / LLM override (null clears it). Only ids in features.yml are taken.
          return void readBody(req)
            .then(async (body) => {
              const userId = typeof body.userId === "string" ? body.userId : "";
              const known = (await users.accounts()).find((a) => a.userId === userId);
              if (!known) return json(res, 404, { error: "No such user" });
              const fields = OVERRIDE_FIELDS.filter((f) => f in body);
              if (!fields.length) return json(res, 400, { error: "Send audio, llm and/or video: { provider, model } or null" });
              const wanted: [OverrideField, { provider: string; model: string } | null][] = [];
              for (const field of fields) {
                const v = body[field] as unknown;
                if (v === null) {
                  wanted.push([field, null]);
                  continue;
                }
                const o = v as { provider?: unknown; model?: unknown } | undefined;
                if (!o || typeof o !== "object" || typeof o.provider !== "string" || typeof o.model !== "string" || !overrideValid(field, { provider: o.provider, model: o.model }))
                  return json(res, 400, { error: `${field}: pick a provider and model from the feature config` });
                wanted.push([field, { provider: o.provider, model: o.model }]);
              }
              const u = await users.forId(userId);
              const who = known.email ?? userId;
              const by = c.email ?? c.userId;
              const before = resolveUserModels(u.store.rawCfg());
              const at = now().toISOString();
              await u.store.updateConfig((raw) => {
                const o = { ...((raw.adminOverrides as Record<string, unknown> | undefined) ?? {}) };
                for (const [field, v] of wanted) {
                  if (v) o[field] = { ...v, by, at };
                  else delete o[field];
                }
                raw.adminOverrides = o;
              });
              const after = resolveUserModels(u.store.rawCfg());
              const said: string[] = [];
              for (const [field, v] of wanted) {
                const from = modelLabel(field, before[field].provider, before[field].model);
                const to = modelLabel(field, after[field].provider, after[field].model);
                await audit(c, who, v ? field : `${field} cleared`, from, to, false);
                trackEvent(v ? "AdminModelOverrideSet" : "AdminModelOverrideCleared", { userId: c.userId, targetUserId: userId, field, from: `${before[field].provider}:${before[field].model}`, to: `${after[field].provider}:${after[field].model}` });
                said.push(v ? `${field}: ${to}` : `${field} override cleared (${to})`);
              }
              envs.delete(userId);
              return json(res, 200, { message: `${who}: ${said.join(", ")}. Applies to their new videos.` });
            })
            .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
        }
        if (req.method === "POST" && url.pathname === "/api/admin/quota") {
          return void readBody(req)
            .then(async (body) => {
              const userId = typeof body.userId === "string" ? body.userId : "";
              const known = (await users.accounts()).find((a) => a.userId === userId);
              if (!known) return json(res, 404, { error: "No such user" });
              const u = await users.forId(userId);
              const who = known.email ?? userId;
              const before = u.store.cfg().quota;
              const said: string[] = [];
              if ("daily" in body) {
                const v = body.daily;
                if (v !== null && !(Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1000)) return json(res, 400, { error: "A limit is a whole number from 0 to 1000, or the default" });
                await u.store.updateConfig((raw) => void (((raw.quota ??= {}) as Record<string, unknown>).daily = v));
                await audit(c, who, "daily", before.daily ?? "default", v ?? "default");
                said.push(v === null ? "uses the default" : `${v} a day`);
              }
              if ("unlimited" in body) {
                if (typeof body.unlimited !== "boolean") return json(res, 400, { error: "unlimited is true or false" });
                const v = body.unlimited;
                await u.store.updateConfig((raw) => void (((raw.quota ??= {}) as Record<string, unknown>).unlimited = v));
                await audit(c, who, "unlimited", before.unlimited, v);
                said.push(v ? "unlimited" : "limited");
              }
              if (body.reset === true) {
                const at = now().toISOString();
                await u.store.updateConfig((raw) => void (((raw.quota ??= {}) as Record<string, unknown>).resetAt = at));
                await audit(c, who, "reset", before.resetAt ?? "never", at);
                said.push("today's usage reset");
              }
              if (!said.length) return json(res, 400, { error: "Send daily, unlimited or reset" });
              envs.delete(userId); // their next job carries the new limit
              return json(res, 200, { message: `${who}: ${said.join(", ")}` });
            })
            .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
        }
        return json(res, 404, { error: "not found" });
      }
      if (req.method === "POST" && url.pathname === "/api/approve") {
        const ep = url.searchParams.get("ep") ?? "";
        if (!/^e\d{2,}$/.test(ep)) return json(res, 400, { error: "ep must look like e01" });
        const message = approveLocally(c.store, ep, "dashboard", now());
        trackEvent("VideoApproved", { userId: c.userId, episode: ep, channel: "dashboard" });
        // Approving continues the run: the tick publishes it.
        const t = start(c, "tick");
        // #128: Instagram too, when connected and not unticked (?instagram=off); it runs in the background.
        return void instagramOnApprove(c, ep, url.searchParams.get("instagram") !== "off")
          .then((igNote) => json(res, 200, { message: message + igNote, tick: t.ok ? "started" : `not started: "${t.running}" is running; it will publish on the next tick` }))
          .catch((e: unknown) => json(res, 500, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/relayout") {
        // S22.7: a waiting video in the other layout. Checked here so the answer is quick; the job re-renders it.
        const ep = url.searchParams.get("ep") ?? "";
        if (!/^e\d{2,}$/.test(ep)) return json(res, 400, { error: "ep must look like e01" });
        if (!sectionVisible("videoSettings")) return json(res, 404, TURNED_OFF);
        return void readBody(req)
          .then((body) => {
            const run = runForEpisode(c.store, ep);
            if (!run) return json(res, 400, { error: `No run made ${ep}` });
            const problem = relayoutProblem(run, body.layout, c.store.cfg());
            if (problem) return json(res, 400, { error: problem });
            const layout = body.layout as LayoutId;
            const r = start(c, "relayout", ["relayout", ep, layout]);
            const to = `${LAYOUTS[layout].label} ${LAYOUTS[layout].ratio}`;
            if (r.ok && r.queued) return json(res, 202, { message: `Waiting in line (${ordinal(r.queued)}) to make ${ep} in ${to}`, queued: r.queued });
            return r.ok ? json(res, 202, { message: `Making ${ep} in ${to}: it comes back for your approval` }) : json(res, 409, { error: `${r.running} is still running: wait for it to finish` });
          })
          .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/reject") {
        const ep = url.searchParams.get("ep") ?? "";
        if (!/^e\d{2,}$/.test(ep)) return json(res, 400, { error: "ep must look like e01" });
        return void readBody(req)
          .then((body) => {
            const reason = typeof (body as { reason?: unknown } | null)?.reason === "string" ? (body as { reason: string }).reason : "";
            json(res, 200, { message: rejectLocally(c.store, ep, "dashboard", now(), reason) });
          })
          .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/ideas") {
        // Ideas by date: add (one per line), edit or delete a waiting one.
        const id = url.searchParams.get("id") ?? "";
        const action = url.searchParams.get("action") ?? "add";
        return void readBody(req)
          .then((body) => {
            const list = c.store.ideas.get();
            const text = typeof body.text === "string" ? body.text : undefined;
            const date = typeof body.date === "string" ? body.date : undefined;
            if (action === "add") {
              const r = addIdeas(list, date ?? "", text ?? "", now());
              c.store.ideas.set(r.list);
              const skipped = (text ?? "").split("\n").filter((l) => l.trim()).length - r.added.length;
              return json(res, 200, { message: `Added ${r.added.length} idea${r.added.length === 1 ? "" : "s"} for ${date}${skipped ? ` (${skipped} already there)` : ""}` });
            }
            if (action === "edit") {
              c.store.ideas.set(editIdea(list, id, { text, date }));
              return json(res, 200, { message: "Saved" });
            }
            if (action === "delete") {
              c.store.ideas.set(deleteIdea(list, id));
              return json(res, 200, { message: "Deleted" });
            }
            return json(res, 400, { error: `unknown action "${action}"` });
          })
          .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/secret") {
        // Show on the Connections card: one key from .env, only to a browser on this computer.
        const name = url.searchParams.get("name") ?? "";
        if (!(SECRET_NAMES as readonly string[]).includes(name)) return json(res, 400, { error: `"${name}" isn't one of the keys shown here` });
        if (!isLocal(req, port, frontends)) return json(res, 403, { error: "Open the dashboard on this computer to see keys" });
        // App keys only for the owner; another user may see only their own (E14).
        if (deps.users && !c.own.includes(name)) return json(res, 403, { error: "You can only show keys you saved yourself" });
        const value = c.env[name]?.trim() ?? "";
        if (!value) return json(res, 404, { error: `${name} isn't set in .env` });
        return json(res, 200, { name, value });
      }
      if (req.method === "POST" && url.pathname === "/api/profile") {
        return void readBody(req)
          .then(async (body) => {
            const input = profileInputSchema.safeParse(body);
            if (!input.success) return json(res, 400, { error: input.error.issues.map((i) => `${String(i.path.at(-1) ?? "input")}: ${i.message}`).join("; ") });
            const part = PROFILE_SECTIONS[input.data.section];
            if (part && !sectionVisible(part)) return json(res, 404, TURNED_OFF);
            await c.store.updateConfig((raw) => applyProfile(raw, input.data));
            return json(res, 200, { message: "Saved: every new script uses it" });
          })
          .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/schedule") {
        return void readBody(req)
          .then(async (body) => {
            const input = scheduleInputSchema.safeParse(body);
            if (!input.success) return json(res, 400, { error: input.error.issues.map((i) => i.message).join("; ") });
            await c.store.updateConfig((raw) => applySchedule(raw, input.data));
            const o = c.store.cfg().ops;
            return json(res, 200, {
              message: o.mode === "scheduled" ? `Saved: videos ${o.days.length === 7 ? "every day" : o.days.join(", ") || "on no days"} at ${o.runAt}, up to ${o.maxPerDay} a day` : "Saved: videos only when you press Generate",
            });
          })
          .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/voice/clone") {
        // E18: the user's recording → a private cloned voice at the provider. Only the provider's id is kept (in their
        // settings); the audio stays in memory and is dropped. The previous clone at that provider is deleted.
        const p = url.searchParams.get("provider");
        const lang = url.searchParams.get("lang"); // S18.7: the language the user read in
        if (!isCloneProvider(p)) return json(res, 400, { error: "Pick Fish Audio or Sarvam" });
        if (!cloneProvidersOn().includes(p)) return json(res, 400, { error: "Cloning at this provider is turned off on this site" }); // E21
        if (url.searchParams.get("consent") !== "1") return json(res, 400, { error: "Tick the box to confirm this is your own voice and you agree to clone it" });
        if (!isCloneLanguage(lang) || !cloneLanguagesOn().includes(lang)) return json(res, 400, { error: "Pick a recording language" });
        const { key: keyName, label } = CLONE_KEYS[p];
        const key = c.env[keyName]?.trim();
        if (!key) return json(res, 400, { error: `Add your ${label} key first (Audio settings)` });
        if (cloning.has(c.userId)) return json(res, 409, { error: "Your voice is already being cloned: wait for it to finish" });
        cloning.add(c.userId);
        return void readAudio(req, CLONE_MAX_BYTES)
          .then(async (audio) => {
            let seconds: number;
            try {
              seconds = readWav(audio).seconds;
            } catch (e) {
              return json(res, 400, { error: e instanceof Error ? e.message : String(e) });
            }
            if (seconds < CLONE_MIN_SECONDS) return json(res, 400, { error: `The recording is ${Math.round(seconds)} s: read the whole paragraph (at least ${CLONE_MIN_SECONDS} s)` });
            if (seconds > CLONE_MAX_SECONDS + 1) return json(res, 400, { error: `The recording is ${Math.round(seconds)} s: keep it under ${CLONE_MAX_SECONDS} s` });
            const old = c.store.cfg().video.clones[p]?.[lang]; // issue #87: one clone per language; this replaces only this language's
            let id: string;
            try {
              ({ id } = await cloneVoice(p, audio, { key, title: `Shorts Agent · ${c.userId}`, transcript: cloneLanguage(lang).paragraph, language: lang, fetch: deps.fetch }));
            } catch (e) {
              return json(res, 502, { error: e instanceof Error ? e.message : String(e) });
            }
            const at = now().toISOString();
            await c.store.updateConfig((raw) => {
              const video = raw.video as { clones?: Record<string, unknown> };
              const mine = (clonesByLanguage(video.clones?.[p]) ?? {}) as Record<string, unknown>;
              raw.video = { ...video, clones: { ...(video.clones ?? {}), [p]: { ...mine, [lang]: { id, at, consentAt: at } } } };
            });
            if (old && old.id !== id) await deleteVoice(p, old.id, { key, fetch: deps.fetch }).catch(() => undefined); // best effort: the new voice is saved
            trackEvent("VoiceCloneCreated", { userId: c.userId, provider: p, language: lang });
            const which = cloneLanguage(lang).code === "hi-IN" ? "Hindi" : "English";
            const where = sectionVisible("voicePicker") ? ` at ${label}` : ""; // issue #104: no provider names in the simple page
            return json(res, 200, { message: `Your ${which} voice is ${where ? "cloned" : "saved"}${where}: new ${which === "Hindi" ? "Hindi and Hinglish" : "English"} videos speak with it`, at });
          })
          .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }))
          .finally(() => cloning.delete(c.userId));
      }
      if (req.method === "POST" && url.pathname === "/api/voice/preview") {
        // S18.6: one short sentence in a voice, on the user's own key, so they can hear it before picking it. The answer
        // is audio/wav; it is kept in memory for an hour (never on disk) and never contains the clone's id.
        return void readBody(req)
          .then(async (body) => {
            const engine = body.engine;
            const language = body.language === "hinglish" ? "hinglish" : "english";
            const choice = typeof body.voice === "string" ? body.voice : "";
            if (engine !== "google" && engine !== "fish" && engine !== "sarvam") return json(res, 400, { error: "Pick Google, Fish Audio or Sarvam to hear a sample" });
            if (!featureOn("voice", engine)) return json(res, 400, { error: "This voice is turned off on this site" }); // E21
            const v = c.store.cfg().video;
            let voice = choice;
            let clone = false;
            if (engine === "google" && !(VOICES[language] as readonly string[]).includes(choice)) return json(res, 400, { error: "Pick one of the Google voices" });
            if (engine === "sarvam" && !isSarvamVoice(language, choice)) return json(res, 400, { error: "Pick one of the Sarvam voices" });
            if (engine === "fish" && choice !== CLONE) return json(res, 400, { error: "Fish Audio speaks only with your cloned voice" });
            if (choice === CLONE) {
              const p = engine as "fish" | "sarvam";
              const saved = cloneFor(v.clones[p], language); // issue #87: the clone read in this language, else the other
              if (!saved) return json(res, 400, { error: `Clone your voice at ${CLONE_KEYS[p].label} first (below)` });
              voice = saved.id;
              clone = true;
            }
            const keyName = engine === "google" ? "GOOGLE_TTS_API_KEY" : CLONE_KEYS[engine].key;
            const key = c.env[keyName]?.trim();
            const label = engine === "google" ? "Google voice" : CLONE_KEYS[engine].label;
            if (!key) return json(res, 400, { error: `Add your ${label} key in Audio settings to hear samples` });
            const fishModel = engine === "fish" ? (pick("voice", "fish", v.fishModel).model as typeof v.fishModel) : undefined;
            const id = [c.userId, engine, voice, language, fishModel ?? ""].join("|");
            const kept = samples.get(id);
            const sendWav = (wav: Uint8Array) => {
              res.writeHead(200, { "content-type": "audio/wav", "content-length": String(wav.length), "cache-control": "no-store" });
              res.end(wav);
            };
            if (kept && Date.now() - kept.at < SAMPLE_TTL_MS) return sendWav(kept.wav);
            if (sampling.has(c.userId)) return json(res, 409, { error: "A sample is already playing: wait for it" });
            sampling.add(c.userId);
            try {
              const wav = await previewVoice({ engine, voice, clone, language, key, fishModel, fetch: deps.fetch });
              samples.delete(id);
              samples.set(id, { wav, at: Date.now() });
              while (samples.size > SAMPLES_KEPT) samples.delete(samples.keys().next().value as string);
              return sendWav(wav);
            } catch (e) {
              return json(res, 502, { error: e instanceof Error ? e.message : String(e) });
            } finally {
              sampling.delete(c.userId);
            }
          })
          .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/voice/remove") {
        // E18: delete the cloned voice at the provider, then forget its id. Without the key it can only be forgotten here.
        const p = url.searchParams.get("provider");
        if (!isCloneProvider(p)) return json(res, 400, { error: "Pick Fish Audio or Sarvam" });
        // Issue #87: `lang` removes that language's clone; without it, every clone at the provider (as before).
        const lang = url.searchParams.get("lang");
        if (lang !== null && !isCloneLanguage(lang)) return json(res, 400, { error: "Pick a recording language" });
        const { key: keyName, label } = CLONE_KEYS[p];
        const mine = c.store.cfg().video.clones[p] ?? {};
        const gone = CLONE_LANGUAGE_CODES.filter((l) => mine[l] && (lang === null || l === lang));
        if (!gone.length) return json(res, 400, { error: `You have no cloned voice at ${label}` });
        const key = c.env[keyName]?.trim();
        return void (async () => {
          let note = "";
          if (key) for (const l of gone) await deleteVoice(p, mine[l]!.id, { key, fetch: deps.fetch });
          else note = ` (your ${label} key is gone, so delete the voice in your ${label} account too)`;
          let left = false;
          await c.store.updateConfig((raw) => {
            const video = raw.video as { clones?: Record<string, unknown>; engine?: string; sarvamVoice?: string; sarvamHinglishVoice?: string };
            const clones = { ...(video.clones ?? {}) };
            const kept = { ...((clonesByLanguage(clones[p]) ?? {}) as Record<string, unknown>) };
            for (const l of gone) delete kept[l];
            left = Object.keys(kept).length > 0;
            if (left) clones[p] = kept;
            else delete clones[p];
            raw.video = { ...video, clones };
            // S18.6: a Sarvam choice of "my cloned voice" goes back to Sarvam's default voice once no clone is left.
            if (p === "sarvam" && !left) {
              if (video.sarvamVoice === CLONE) raw.video = { ...(raw.video as object), sarvamVoice: SARVAM_DEFAULT.english };
              if (video.sarvamHinglishVoice === CLONE) raw.video = { ...(raw.video as object), sarvamHinglishVoice: SARVAM_DEFAULT.hinglish };
            }
          });
          const which = gone.length === 1 ? `${gone[0] === "hi-IN" ? "Hindi" : "English"} ` : "";
          if (!sectionVisible("voicePicker")) return json(res, 200, { message: `Your ${which}voice is removed${key ? "" : " here; ask support to delete the copy kept by our voice partner"}` }); // issue #104
          return json(res, 200, { message: `Your ${which}cloned voice is deleted at ${label}${note}` });
        })().catch((e: unknown) => json(res, 502, { error: e instanceof Error ? e.message : String(e) }));
      }
      if (req.method === "POST" && url.pathname === "/api/settings") {
        // The profile card's dropdowns: video language and length, saved (MongoDB or config.json) for the next new video.
        return void readBody(req)
          .then(async (body) => {
            // Issue #95: the video model and video engine are not settings any more: an old page or an edited request
            // that still sends them is answered as if they were not there.
            const sent = body && typeof body === "object" && !Array.isArray(body) ? { ...body } : body;
            if (sent && typeof sent === "object") for (const k of RETIRED_SETTINGS) delete (sent as Record<string, unknown>)[k];
            const input = settingsInputSchema.safeParse(sent);
            if (!input.success) return json(res, 400, { error: input.error.issues.map((i) => `${i.path.join(".") || "settings"}: ${i.message}`).join("; ") });
            // E21: hidden sections can't be changed, and a turned-off provider or model is refused.
            if (settingsSections(input.data).some((s) => !sectionVisible(s))) return json(res, 404, TURNED_OFF);
            const off = disabledChoice(input.data);
            if (off) return json(res, 400, { error: off });
            const cfg = await c.store.updateConfig((raw) => applySettings(raw, input.data));
            // #22 (E26): the channel category and default template picked in Video templates.
            if (input.data.template !== undefined || input.data.category !== undefined)
              trackEvent("TemplateSelected", { userId: c.userId, template: cfg.template.id ?? undefined, category: cfg.template.category ?? undefined, scope: "default" });
            return json(res, 200, { message: "Saved: applies to the next new video", language: cfg.language, targetSeconds: cfg.script.targetSeconds, layout: cfg.video.layout });
          })
          .catch((e: unknown) => json(res, 400, { error: e instanceof Error ? e.message : String(e) }));
      }
      return json(res, 404, { error: "not found", hint: "This is the API; the dashboard is the frontend: run npm run dashboard in the repository root." });
    } catch (e) {
      return json(res, 500, { error: e instanceof Error ? e.message : String(e) });
    }
  }
}

/** `dashboard` command: listen on 127.0.0.1 only. */
export function serve(deps: ServerDeps, port = PORT): Promise<Server> {
  const server = createDashboard(deps);
  return new Promise((done, fail) => {
    server.once("error", (e: NodeJS.ErrnoException) =>
      fail(e.code === "EADDRINUSE" ? new Error(`Port ${port} is busy: is the dashboard already running? Open http://127.0.0.1:${port}`) : e),
    );
    server.listen(port, "127.0.0.1", () => done(server));
  });
}
