// Command router; owns the pipeline order.
import { linkedinTick, type TickUser } from "./lib/linkedinTick.ts";
import { migrate, migrateUser } from "./lib/migrate.ts";
import { postingStopped } from "./lib/ownerai.ts";
import { fakeSender, postDue, startPoster, type Senders } from "./lib/poster.ts";
import { collectNumbers, type Readers } from "./lib/numbers.ts";
import { instagramNumbers, xNumbers, youtubeNumbers } from "./lib/numberreaders.ts";
import { appMails, sampleMails, type MailUser } from "./lib/appmail.ts";
import { videoRow } from "./api/videos.ts";
import { handReminders, siteBase } from "./lib/handtick.ts";
import { drawFor } from "./lib/liImage.ts";
import { linkedinNotify } from "./lib/linkedinMail.ts";
import { eventsConfig, flushEvents, startEventTimer, trackEvent } from "./lib/events.ts";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import * as analytics from "./agents/analytics.ts";
import * as approval from "./agents/approval.ts";
import * as ownscript from "./agents/ownscript.ts";
import * as cover from "./agents/cover.ts";
import * as factcheck from "./agents/factcheck.ts";
import * as review from "./agents/review.ts";
import * as specs from "./agents/specs.ts";
import * as specreview from "./agents/specreview.ts";
import * as safety from "./agents/safety.ts";
import { uploadDraft } from "./agents/draft.ts";
import * as feedback from "./agents/feedback.ts";
import * as framecheck from "./agents/framecheck.ts";
import * as hello from "./agents/hello.ts";
import * as hooks from "./agents/hooks.ts";
import * as publish from "./agents/publish.ts";
import * as research from "./agents/research.ts";
import * as script from "./agents/script.ts";
import * as strategy from "./agents/strategy.ts";
import * as style from "./agents/style.ts";
import * as transcribe from "./agents/transcribe.ts";
import * as video from "./agents/video.ts";
import { parseRunArgs } from "./lib/args.ts";
import { targetMisses, timingsReport, timingsText } from "./lib/timings.ts";
import { cleanup, cleanupDue, defaultRoots } from "./lib/cleanup.ts";
import type { Run } from "./lib/store.ts";
import { currentRunId, newRunId, readJSON, ROOT, store, writeJSON } from "./lib/store.ts";
import { ask, claudeLoginHere } from "./lib/llm.ts";
import { createAuth, login } from "./lib/oauth.ts";
import { checkKeys, keyReport } from "./lib/keycheck.ts";
import { jobQuota, quotaExceeded } from "./lib/quota.ts";
import { FACELESS } from "./lib/looks.ts";
import { findTemplate, snapshotFor, templateProblem, templates } from "./lib/templates.ts";
import { quotaCommand } from "./quotacmd.ts";
import { describe as describeJobs, install as installJobs, remove as removeJobs } from "./lib/osjobs.ts";
import { PORT, serve } from "./api/server.ts";
import { telegramFromEnv } from "./lib/telegram.ts";
import { createUploader, quotaLimit, youtube } from "./lib/youtube.ts";
import { instagramSender } from "./lib/postinstagram.ts";
import { mediaLink } from "./lib/postmedia.ts";
import { youtubeSender } from "./lib/postyoutube.ts";
import { runOfStory } from "./lib/appvideo.ts";
import type { PostStore } from "./lib/posts.ts";
import type { AppPost, IdeaSet } from "./api/types.ts";
import { xCost, xSender } from "./lib/postx.ts";
import { freshToken } from "./lib/social.ts";
import { linkedinSender } from "./lib/postlinkedin.ts";
import { card, cardsOf, drawCard } from "./lib/cards.ts";
import { appSettings } from "./lib/appsettings.ts";
import { runPipeline, runStep, type Agent, type PipelineDeps } from "./pipeline.ts";
import { planReport, statusText } from "./status.ts";
import { connectDb, storageLine, userIdOf } from "./lib/db.ts";
import { exportConfig, openStore, syncVideos, type Opened } from "./lib/persist.ts";
import { allowed, features, sectionVisible, setAdminAllow, syncSaved } from "./lib/features.ts";
import { allowListOf } from "./lib/overrides.ts";
import { loginFromEnv } from "./lib/auth.ts";
import { busyJobs, createUsers, type Users } from "./lib/users.ts";
import { connectionRemoved, forgetYouTube } from "./lib/ytconnect.ts";
import { OWN_ONLY_NAMES, SHARED_YT_NAMES } from "./lib/secrets.ts";

/** The personal keys (and Claude's login tokens) a job on its user's own keys must never pick up from .env. */
const PERSONAL = [...OWN_ONLY_NAMES, "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN"];
import { spawnSync } from "node:child_process";
import type { Database } from "./lib/db.ts";
import { blobFromEnv } from "./lib/blob.ts";
import { BLOB_TMP, coverOf, expireRun, mp4Of } from "./lib/videofiles.ts";
import { mailSettings, sendMail, smtpMailer } from "./lib/mail.ts";
import { approveLocally, processUpdates, recentRuns, relayoutLocally } from "./tick.ts";
import { EDIT_STYLE_IDS, isEditStyleId } from "./lib/editing.ts";
import { isLayoutId, LAYOUT_IDS } from "./lib/layouts.ts";
import { parseRecordArgs, type RecordingInfo } from "./lib/recording.ts";
import { autorun, due, lastAutorun, liveLock, lockFile, markerPath, releaseLock, spawnAutorun, type Made } from "./autorun.ts";
import { validDate } from "./lib/ideas.ts";
import { GADGET_TEMPLATE, gadgetInputSchema } from "./lib/gadget.ts";
import { checkOwnScript, cleanScriptText, lengthProblem, ownScriptInputSchema } from "./lib/ownscript.ts";

// #92: no script review stop (the `review` step is gone): the creator approves the finished video.
const PLAN = ["research", "hooks", "strategy", "script", "factcheck", "safety", "style"];
const PIPE = [...PLAN, "video", "framecheck", "cover", "approval", "publish"];
/** E32 (issue #16): a Recording Studio video: the creator's own words and voice, so no writing steps. */
const RECORD_PIPE = ["transcribe", "video", "framecheck", "cover", "approval", "publish"];
/** The steps of a run: a recording's, or the full pipeline. */
/** E38 (issue #89): a 3D Gadget Showcase: the specs are looked up and reviewed by the creator before anything is written. */
const GADGET_PIPE = ["specs", "specreview", ...PIPE];
/** E42 (issue #112): "Use my own script": the creator's words are the script; the fact check reports and never rewrites them. */
const OWN_PIPE = ["ownscript", "factcheck", "safety", "style", "video", "framecheck", "cover", "approval", "publish"];
// S41.1: the order steps are shown in by `timings` (every pipeline's steps).
const TIMING_ORDER = ["transcribe", "ownscript", "specs", "specreview", ...PIPE];
const pipeOf = (id: string): string[] => {
  const run = store.runState(id);
  return run.recording ? RECORD_PIPE : run.ownScript ? OWN_PIPE : run.gadget ? GADGET_PIPE : PIPE;
};

// Each agent is added here by its own story.
const agents = new Map<string, Agent>([
  ["hello", (state) => hello.run(state)],
  ["research", (state) => research.run(state)],
  ["ownscript", (state) => ownscript.run(state)], // E42: the creator's own script
  ["specs", (state) => specs.run(state)], // E38: the gadget's specs with sources
  ["specreview", (state) => specreview.run(state)], // E38: the creator reviews and picks the specs
  ["hooks", (state) => hooks.run(state)],
  ["strategy", (state) => strategy.run(state)],
  ["script", (state) => script.run(state)],
  ["factcheck", (state) => factcheck.run(state)],
  ["safety", (state) => safety.run(state)], // E28: Monetization Safety
  ["review", (state) => review.run(state)], // E28: the creator reviews the script
  ["style", (state) => style.run(state)],
  ["transcribe", (state) => transcribe.run(state)], // E32: Recording Studio
  ["video", (state) => video.run(state)],
  ["framecheck", (state) => framecheck.run(state)],
  ["cover", (state) => cover.run(state)],
  ["approval", (state) => approval.run(state)],
  ["publish", (state) => publish.run(state)],
]);

const deps: PipelineDeps = {
  store,
  agents,
  // S41.2: the title/caption/tags are written beside the video (S41.3: the safety check is its own step beside the
  // fact check now, lib/nodes.ts).
  early: (run, step) => {
    if (step === "factcheck" && !run.done.includes("video")) video.startEarlyVoice(run); // S43.5
    if (step === "video" && !run.done.includes("cover")) cover.startEarlyMeta(run);
  },
  // Failures go to Telegram when it's set up; otherwise they're only in the run log.
  notify: async (text) => {
    const tg = telegramFromEnv();
    if (tg.configured()) await tg.notify(text);
  },
};

// Commands that exist but are built later: name -> story in backlog.md.
const LATER = new Map<string, string>();

const HELP = `Usage: npx tsx src/cli.ts <command>
  status                     what's connected, last run log
  plan [--new] [--topic "t"] research to fact-checked script, no video (--topic: you pick the topic)
  run [--new] [--topic "t"] [--layout reel|desktop] [--writer provider:model] [--template <id>] [--angle "text"] [--run <id>]  full pipeline; resumes from the last finished step
  step <name>                re-run one agent on today's run
  tick                       publish approved, analytics (every 30 min)
  record --upload <id> [--lang en|hi|auto] [--name "t"] [--layout reel|desktop] [--style clean]  E32: a Recording Studio upload → a video over your own voice
  relayout <eNN> reel|desktop  switch a waiting video to the other layout (same script and voice; re-rendered, asked again)
  timings [--last 20] [--run <id>] [--json] [--check]  S41.1: time per step and sub-step (median, p90), critical path marked; S41.8: --check exits 1 when a target in features.yml is missed
  approve <eNN>              approve without Telegram
  posted <eNN> <link or id>  record a manual upload
  draft <eNN>                upload an approved episode as a private draft (no publish time)
  autorun [--date YYYY-MM-DD] a scheduled day's videos now: that day's ideas (up to ops.maxPerDay), else an AI-picked topic
  schedule [--print]         install the 30-min tick as an OS job; the tick starts autorun on the days and time set in the dashboard
  unschedule                 remove it
  cleanup [--dry-run]        delete temp files, old contact sheets, voices of archived episodes (tick runs it weekly)
  db sync | db export        MongoDB (MONGODB_URI set): copy profile + every video in · write the profile back to config.json
  analytics | seed | login | telegram-id | check-keys | dashboard
  quota list|set|reset|default  E24: the daily video quota per user (Admin → Users from the terminal)
  mail-test <email>          send a test email (SMTP_USER + SMTP_PASS in .env: the dashboard's login codes)`;

/** E17/E24: a user's new video past their daily quota stops here (the dashboard checks first; this is the last word). */
function checkDailyLimit(): void {
  const over = quotaExceeded(jobQuota(store, process.env, new Date()));
  if (over) throw new Error(over.error);
}

/** E24: a new video's run starts now (what the daily quota counts, in its timezone). */
function stampStart(id: string, template?: string): void {
  const run = store.runState(id);
  if (run.startedAt) return;
  run.startedAt = new Date().toISOString();
  // E23: the video keeps a snapshot of its template (this video's choice, else the user's default), so a later
  // change to the template or to the choice never changes it.
  run.template = snapshotFor({ video: template, saved: store.cfg().template });
  run.save();
}

function runId(args: string[]): string {
  const { fresh, topic, layout, writer, run: given, template, angle, gadget, ownScript } = parseRunArgs(args);
  if (template) {
    const problem = templateProblem(template);
    if (problem) throw new Error(problem);
  }
  if (given && (fresh || !store.allRuns().includes(given))) throw new Error(fresh ? "Use --new or --run, not both" : `There is no run ${given}`);
  // E25: Retry goes on with that video's own run; its done steps are skipped (and not paid for again).
  const id = given ?? (fresh ? newRunId() : currentRunId());
  // E24: a run that doesn't exist yet is a new video, with or without --new: it counts, so it's checked first.
  const isNew = fresh || !store.allRuns().includes(id);
  if (isNew) {
    checkDailyLimit();
    stampStart(id, template);
    // #92: no script review: the creator approves the finished video.
    const started = store.runState(id);
    // E37 (issue #84): the run keeps the voice and writer it starts with (the owner's override, else the user's own),
    // so a later override or change applies to new videos only, and a resumed video keeps its own.
    const view = store.cfg();
    started.voiceModel = { engine: view.video.engine, ...(view.video.engine === "fish" && view.video.fishModel ? { fishModel: view.video.fishModel } : {}) };
    const forced = store.rawCfg().adminOverrides?.llm;
    if (forced && allowed("writer", forced.provider, forced.model)) started.writer = { provider: forced.provider, model: forced.model };
    started.save();
  } else if (template) {
    // E23: a run that hasn't written its script yet can still take this video's template.
    const run = store.runState(id);
    if (run.done.includes("script")) throw new Error(`Run ${id} already wrote its script: add --new to make one with ${template}`);
    run.template = snapshotFor({ video: template, saved: store.cfg().template });
    run.save();
  }
  if (layout) {
    // E22: this video's layout; the video step keeps it (a run that already made its video keeps the one it has).
    const run = store.runState(id);
    if (run.done.includes("video") && run.layout !== layout) throw new Error(`Run ${id} already made its video: add --new to make one in ${layout}`);
    run.layout = layout;
    run.save();
  }
  if (writer && !store.rawCfg().adminOverrides?.llm) {
    // E23: the AI that writes this video (Create → "Write with"); its steps and edits use it (pipeline.ts pinWriter).
    // E37: an admin override of the user's AI wins over it (the run already carries the override's writer).
    if (!allowed("writer", writer.provider, writer.model)) throw new Error(`${writer.provider}:${writer.model} isn't offered: pick a writer from Profile → AI settings`);
    const run = store.runState(id);
    if (run.done.includes("script")) throw new Error(`Run ${id} already wrote its script: add --new to write one with ${writer.provider}:${writer.model}`);
    run.writer = writer;
    run.save();
  }
  if (gadget) {
    // E38 (issue #89): a 3D Gadget Showcase: the gadget, its images and its specs (looked up, then reviewed by the creator).
    const run = store.runState(id);
    if (run.done.includes("specs")) throw new Error(`Run ${id} already looked up its specs: add --new for another gadget`);
    const g = gadgetInputSchema.parse(JSON.parse(gadget));
    run.gadget = g;
    run.requestedTopic ??= `${g.name}${g.focus ? `: ${g.focus}` : ""}`;
    run.template = snapshotFor({ video: GADGET_TEMPLATE, saved: store.cfg().template });
    run.save();
  }
  if (ownScript) {
    // E42 (issue #112): the creator's own script: checked here as well as by the API, kept as they wrote it.
    const run = store.runState(id);
    if (run.done.includes("ownscript")) throw new Error(`Run ${id} already has its script: add --new to make another`);
    const input = ownScriptInputSchema.parse(JSON.parse(ownScript));
    const text = cleanScriptText(input.text);
    const problem = lengthProblem(checkOwnScript(text, store.cfg().script.wordsPerSecond[input.language ?? "english"]));
    if (problem) throw new Error(problem);
    run.ownScript = { text, title: input.title, language: input.language };
    run.theme = input.theme; // #188: kept on the run, so this video never changes with the default
    if (input.captions || input.editing) run.editing = { editing: input.editing ?? "clean", captions: input.captions ?? null }; // #189
    run.save();
  }
  if (angle) {
    // E28: the creator's own angle (Create → Your angle): the script is built around it.
    const run = store.runState(id);
    if (run.done.includes("script")) throw new Error(`Run ${id} already wrote its script: add --new to use your angle`);
    run.angle = angle;
    run.save();
  }
  if (topic) {
    const run = store.runState(id);
    if (run.done.includes("strategy")) throw new Error(`Run ${id} already picked its topic: add --new to start another run with "${topic}"`);
    run.requestedTopic = topic;
    run.save();
  }
  if (isNew) startedEvent(id, false);
  return id;
}

/** #22: a new video started (Create, the CLI or a scheduled day), with the choices it was made with. */
function startedEvent(id: string, scheduled: boolean): void {
  const run = store.runState(id);
  const cfg = store.cfg();
  const tpl = run.template as { id?: string; category?: string | null } | undefined;
  const writer = run.writer as { provider?: string; model?: string } | undefined;
  const quota = jobQuota(store, process.env, new Date()); // E24: this video counted
  trackEvent("VideoGenerationStarted", {
    runId: id,
    quotaUsed: quota.used,
    quotaLimit: quota.limit ?? undefined,
    firstVideo: store.allRuns().length === 1,
    layout: typeof run.layout === "string" ? run.layout : cfg.video.layout,
    language: cfg.language,
    template: tpl?.id,
    category: tpl?.category ?? undefined,
    writerProvider: writer?.provider ?? cfg.llm.provider,
    writerModel: writer?.model,
    hasAngle: typeof run.angle === "string" && run.angle.length > 0,
    reviewScript: run.reviewScript === true,
    scheduled,
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One video on a new run for autorun: waits (up to 3 h) while another run holds the pipeline. */
async function makeVideo(topic: string | undefined): Promise<Made> {
  for (let tries = 0; ; tries++) {
    const id = newRunId();
    try {
      stampStart(id);
      if (topic) {
        const run = store.runState(id);
        run.requestedTopic = topic;
        run.save();
      }
      startedEvent(id, true);
      const run = await runPipeline(PIPE, id, deps);
      const episode = typeof run.episode === "string" ? run.episode : undefined;
      return run.failed
        ? { runId: id, ok: false, ...(episode ? { episode } : {}), error: `${run.failed} failed: ${run.log.at(-1) ?? ""}` }
        : { runId: id, ok: true, ...(episode ? { episode } : {}) };
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      if (/Another run is in progress/.test(text) && tries < 180) {
        if (tries === 0) console.log("autorun: another run is in progress; waiting for it");
        await sleep(60_000);
        continue;
      }
      return { runId: id, ok: false, error: text };
    }
  }
}

/** Stats snapshots, day-3 verdicts and what follows them (remix, lesson). */
async function checkStats(): Promise<void> {
  const lines = await analytics.snapshotAll({
    store,
    yt: youtube.hasKey() ? youtube : null,
    analytics: analytics.analyticsFromEnv(store.dataDir),
    now: () => new Date(),
  });
  for (const { episode, verdict } of analytics.judgeAll(store, new Date())) lines.push(`analytics: ${analytics.verdictLine(episode, verdict)}`);
  lines.push(...(await feedback.followUp()));
  for (const line of lines) console.log(line);
  if (!lines.length) console.log("analytics: no stats due");
}

/** Tick resumes runs that are past the cover (or asked to retry), not published, and not rejected. */
function resumable(run: Run): boolean {
  const status = approval.approvalOf(run)?.status;
  if (status === "rejected" || run.done.includes("publish")) return false;
  return run.done.includes("cover") || status === "retry";
}

function runCleanup(dryRun: boolean): void {
  const cfg = store.cfg();
  const archived = new Set(store.posted.get().flatMap((p) => (p.archive && existsSync(p.archive) ? [p.episode] : [])));
  const { lines, bytes } = cleanup(defaultRoots(ROOT, store.dataDir, cfg.video.project, cfg.archive.root), archived, Date.now(), dryRun);
  for (const l of lines) console.log(l);
  console.log(`cleanup: ${lines.length ? `${dryRun ? "would free" : "freed"} ${(bytes / 1e6).toFixed(1)} MB` : "nothing to delete"}`);
  if (!dryRun) writeJSON(join(store.dataDir, "cleanup.json"), { at: new Date().toISOString(), freedBytes: bytes });
}

/** The open storage (MongoDB or files); the dashboard's login uses its database. */
let opened: Opened | null = null;

/** Every user's profile and data (E14), with MongoDB. OWNER_EMAIL is the login of the existing user (SHORTS_USER_ID). */
function usersOf(db: Database): Users {
  const ownerId = userIdOf(process.env);
  const ownerEmail = process.env.OWNER_EMAIL?.trim().toLowerCase() || undefined;
  return createUsers({ root: ROOT, dir: db.directory(ownerId, ownerEmail), ownerId, ownerStore: store, env: process.env });
}

/** E57 (#236): the platforms numbers can be read from, each with the user's own connection. */
function realReaders(users: Users): Readers {
  const youtube = youtubeNumbers(async (userId) => {
    const u = await users.forId(userId);
    const env = await users.envFor(u);
    const auth = createAuth({ clientId: env.YT_CLIENT_ID, clientSecret: env.YT_CLIENT_SECRET, dataDir: u.store.dataDir, env });
    return env.YT_CLIENT_ID && env.YT_CLIENT_SECRET && auth.loggedIn() ? auth.accessToken() : null;
  });
  const instagram = instagramNumbers(async (userId) => {
    const c = await users.instagram(userId)?.load();
    return c && !c.needsReconnect ? c.token : null;
  });
  // Each X read costs money and is not in the posting cap, so it is off until the owner turns it on.
  const x = xNumbers(async (userId) => {
    const vault = users.social(userId, "x");
    if (!vault || !(await vault.load())) return null;
    const c = await freshToken(process.env, userId, vault, { now: Date.now() });
    return c.needsReconnect ? null : c.token;
  });
  return { youtube, instagram, ...(process.env.X_READ_NUMBERS === "true" ? { x } : {}) };
}

/** E54 (#223): who gets emails, and their choices. A video that just finished makes its draft ready, so it is mailed
    even when the app is closed. */
async function mailUsers(users: Users, posts: PostStore): Promise<MailUser[]> {
  const emails = new Map((await users.accounts()).map((a) => [a.userId, a.email]));
  const out: MailUser[] = [];
  for (const id of await users.userIds()) {
    const u = await users.forId(id);
    const settings = appSettings(u.store.cfg(), "en");
    for (const post of await posts.list<AppPost>(id, "posts")) {
      if (post.deletedAt || post.kind !== "video" || post.detail !== "making" || !post.setId) continue;
      const set = await posts.get<IdeaSet>(id, "sets", post.setId);
      const run = set && runOfStory(set, u.store.allRuns().map((r) => u.store.runState(r)));
      if (!run || videoRow(run, false).state !== "completed") continue;
      const mp4 = (run.render as { mp4: string }).mp4;
      await posts.put<AppPost>(id, "posts", { ...post, media: [mp4], detail: "check", updatedAt: new Date().toISOString(), version: post.version + 1 }, post.version);
    }
    out.push({ id, email: emails.get(id) ?? null, alerts: settings.alerts, zone: settings.timeZone === "auto" ? u.store.cfg().publish.timezone || "Asia/Kolkata" : settings.timeZone });
  }
  return out;
}

/** E54: the platforms the posting engine can really send to, each with the user's own connection. */
function realSenders(users: Users, posts: PostStore): Senders {
  /** The post's finished video, on this computer. */
  const videoFile = async (userId: string, post: AppPost) => {
    const u = await users.forId(userId);
    const set = post.setId ? await posts.get<IdeaSet>(userId, "sets", post.setId) : null;
    // S61.4: a video copied from the old app names its run.
    const run = post.runId && u.store.allRuns().includes(post.runId) ? u.store.runState(post.runId) : set && runOfStory(set, u.store.allRuns().map((id) => u.store.runState(id)));
    if (!run) throw new Error("The video file is gone. Make it again.");
    const tmp = join(u.store.dataDir, "cache");
    mkdirSync(tmp, { recursive: true });
    return { run, tmp, file: await mp4Of(run, blobFromEnv(await users.envFor(u)), tmp) };
  };
  /** A user's cards and video, as LinkedIn and X upload them. */
  const files = async (userId: string) => {
    const u = await users.forId(userId);
    const cards = (post: AppPost) => cardsOf(post, appSettings(u.store.cfg(), "en").name);
    return {
      pictures: (post: AppPost) => cards(post).length,
      picture: (post: AppPost, n: number) => card(join(u.store.dataDir, "cards"), cards(post)[n]!, post.photo ?? undefined, drawCard(ROOT)),
      video: async (post: AppPost) => readFileSync((await videoFile(userId, post)).file),
    };
  };
  // #221: X costs money, so nothing is sent there until the owner sets a monthly cap.
  const cap = Number(process.env.X_MONTHLY_CAP_USD?.trim() || 0);
  const x = xSender(async (userId) => {
    const vault = users.social(userId, "x");
    if (!vault || !(await vault.load())) return null;
    const c = await freshToken(process.env, userId, vault, { now: Date.now() });
    return c.needsReconnect ? null : { token: c.token, ...(await files(userId)) };
  }, {
    cap,
    async spent() {
      const month = new Date().toISOString().slice(0, 7);
      let sum = 0;
      for (const id of await users.userIds())
        for (const p of await posts.list<AppPost>(id, "posts"))
          if (p.deliveries.some((d) => d.platform === "x" && (d.state === "posted" || d.state === "sending") && d.at?.startsWith(month))) sum += xCost(p.text.x ?? "");
      return sum;
    },
  });
  const linkedin = linkedinSender(async (userId) => {
    const c = await users.social(userId, "linkedin")?.load();
    if (!c || c.needsReconnect || Date.parse(c.expiresAt) < Date.now()) return null;
    return {
      accountId: c.accountId,
      token: c.token,
      ...(process.env.LINKEDIN_API_VERSION ? { version: process.env.LINKEDIN_API_VERSION } : {}),
      ...(await files(userId)),
    };
  });
  const youtube = youtubeSender(async (userId) => {
    const u = await users.forId(userId);
    const env = await users.envFor(u);
    const auth = createAuth({ clientId: env.YT_CLIENT_ID, clientSecret: env.YT_CLIENT_SECRET, dataDir: u.store.dataDir, env });
    if (!env.YT_CLIENT_ID || !env.YT_CLIENT_SECRET || !auth.loggedIn()) return null;
    return {
      uploader: createUploader({ accessToken: () => auth.accessToken(), units: { dataDir: u.store.dataDir, today: u.store.today, limit: () => quotaLimit(env, "write") } }),
      async video(post) {
        const { run, file, tmp } = await videoFile(userId, post);
        return { file, cover: await coverOf(run, blobFromEnv(env), tmp), tags: (run.meta as { tags?: string[] } | undefined)?.tags ?? [] };
      },
    };
  });
  const base = process.env.PUBLIC_BASE_URL?.trim();
  const instagram = instagramSender(async (userId) => {
    const connection = base ? await users.instagram(userId)?.load() : null;
    if (!connection || connection.needsReconnect || connection.accountType === "PERSONAL") return null;
    return { connection, link: (post, n) => mediaLink(base!, userId, post.id, n, Date.now()) };
  });
  return { youtube, instagram, linkedin, ...(cap > 0 ? { x } : {}) };
}

/** E15: deletes each video one day after it was done (bucket objects, local files, then the MongoDB entry via the save). */
async function expireVideos(): Promise<void> {
  const blob = blobFromEnv(process.env);
  const now = new Date();
  for (const id of store.allRuns()) {
    const run = store.runState(id);
    try {
      if (await expireRun(run, blob, BLOB_TMP, now)) {
        console.log(`  ${String(run.episode)}: video deleted (1 day after it was done)`);
        // E32: a Recording Studio video's upload and its extracted voice go with it.
        rmSync(join(store.dataDir, "recordings", id), { recursive: true, force: true });
      }
    } catch (e) {
      console.log(`  ${String(run.episode)}: couldn't delete the video yet (${e instanceof Error ? e.message : e}); the next tick tries again`);
    }
  }
}

/**
 * E16, one rule for everyone: with login on (MongoDB + email), the owner's keys come from their saved keys too, like every
 * user's. Their .env keys are copied in once; then a command run here uses the saved keys, never .env's or this machine's
 * Claude login. A job started for a user already has its env (SHORTS_OWN_KEYS).
 */
async function ownerKeys(): Promise<void> {
  // A job started for a user (the dashboard, the tick) already has exactly its user's keys: nothing to copy or load.
  // Its SHORTS_USER_ID is that user, so it must never run the owner's copy either.
  if (process.env.SHORTS_OWN_KEYS === "1") return;
  if (!opened?.db || !loginFromEnv(process.env, opened.db.auth).auth) return;
  const users = usersOf(opened.db);
  const said = await users.importOwnerKeys();
  if (said) console.log(said);
  const env = await users.envFor(await users.forId(users.ownerId));
  for (const n of PERSONAL) delete process.env[n];
  Object.assign(process.env, env);
}

/**
 * S19.10: a user who removed the app in their Google account (or whose connection Google ended) is disconnected here, and
 * what YouTube told us about them is deleted, within the tick (every 30 minutes), well inside the policy's 7 days.
 */
async function removedYouTube(users: Users, u: Awaited<ReturnType<Users["forId"]>>): Promise<void> {
  const env = await users.envFor(u);
  if (!env.SHORTS_YT_TOKEN || !env.YT_CLIENT_ID || !env.YT_CLIENT_SECRET) return;
  try {
    await createAuth({ clientId: env.YT_CLIENT_ID, clientSecret: env.YT_CLIENT_SECRET, dataDir: u.store.dataDir, env }).accessToken();
  } catch (e) {
    if (!connectionRemoved(e)) return; // a network hiccup or a wrong app: not the user's decision
    await users.tokens(u.userId, u.store.dataDir)?.remove();
    await forgetYouTube(u.store);
    console.log(`— ${u.userId}: YouTube access was removed in Google; the connection and its YouTube data are deleted`);
  }
}

/** `tick` with MongoDB: one tick per user, one after another, each with that user's folder and keys. */
async function tickAll(db: Database): Promise<void> {
  const users = usersOf(db);
  // E36: LinkedIn drafts first, in this process, for every user (YouTube or not), each on their own keys and AI.
  if (sectionVisible("linkedin")) {
    const li: TickUser[] = [];
    for (const id of await users.userIds()) {
      const u = await users.forId(id);
      const env = await users.envFor(u);
      const cfgOf = () => u.store.cfg();
      li.push({ id, tz: cfgOf().publish.timezone || "Asia/Kolkata", writer: { root: ROOT, cfg: cfgOf, now: () => new Date(), ask: (p, s, o) => ask(p, s, { ...o, env, llm: cfgOf().llm }) }, draw: drawFor(env), dataDir: u.store.dataDir });
    }
    for (const line of await linkedinTick(db.linkedin, li, new Date())) console.log(line);
    // S36.9: the approval emails and reminders (only with email set up, and a site address for the links).
    const mail = mailSettings(process.env);
    const base = (process.env.DASHBOARD_ORIGINS ?? process.env.DASHBOARD_ORIGIN ?? "").split(",")[0]?.trim() || "http://127.0.0.1:4789";
    if (mail) {
      const emails = new Map((await users.accounts()).map((a) => [a.userId, a.email]));
      const who = li.map((u) => ({ id: u.id, email: emails.get(u.id) ?? null, tz: u.tz }));
      for (const line of await linkedinNotify(db.linkedin, who, smtpMailer(mail), base, new Date())) console.log(line);
    }
  }
  // E52 S52.7 (#209): reminders for posts the user posts by hand.
  const handMail = sectionVisible("unifiedApp") ? mailSettings(process.env) : null;
  if (handMail) {
    const emails = (await users.accounts()).map((a) => ({ id: a.userId, email: a.email }));
    for (const line of await handReminders(db.posts, emails, smtpMailer(handMail), siteBase(process.env), new Date())) console.log(line);
  }
  for (const id of await users.userIds()) {
    const u = await users.forId(id);
    await removedYouTube(users, u);
    if (!u.owner && !u.store.cfg().channel.trim()) {
      console.log(`— ${id}: skipped (YouTube not connected yet)`);
      continue;
    }
    console.log(`— ${id}`);
    const env = { ...(await users.envFor(u)), SHORTS_TICK_ONE: "1" };
    const r = spawnSync(process.execPath, ["--import", "tsx", join(ROOT, "src", "cli.ts"), "tick"], { cwd: ROOT, env, stdio: "inherit", windowsHide: true });
    if (r.status !== 0) console.log(`— ${id}: tick failed (exit ${r.status ?? r.error?.message}); the other users go on`);
  }
}

async function main([command, ...args]: string[]): Promise<void> {
  const envFile = join(ROOT, ".env");
  // A job started for a user (SHORTS_OWN_KEYS=1) carries exactly that user's keys: .env must not fill in the ones it lacks.
  const given = new Set(PERSONAL.filter((n) => process.env[n] !== undefined));
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  if (process.env.SHORTS_OWN_KEYS === "1") {
    for (const n of PERSONAL) if (!given.has(n)) delete process.env[n];
    // E19: the site's shared YouTube app reaches a job only as YT_* (envFor), never under its own names.
    for (const n of Object.values(SHARED_YT_NAMES)) delete process.env[n];
  }

  // E21: the feature config is checked before anything else: an invalid features.yml stops the server and every job.
  features();
  // E23: so is the templates file (config/templates.yml).
  templates();

  // Profile + settings come from MongoDB when MONGODB_URI is set, else config.json (lib/persist.ts).
  // status and db connect on their own; the dashboard keeps the store open while it serves.
  if (!["status", "db", "help", "--help", undefined].includes(command)) opened = await openStore(store, process.env);
  // E21: a job (scheduled ones too) first moves this user's turned-off choices to the defaults, and says so.
  if (!["status", "db", "help", "--help", "dashboard", undefined].includes(command)) for (const line of await syncSaved(store)) console.log(`settings: ${line}`);
  // E37: the models the owner assigned to this user are allowed in this job even when off for everyone.
  if (!["status", "db", "help", "--help", "dashboard", undefined].includes(command)) setAdminAllow(allowListOf(store.rawCfg().adminOverrides));
  await ownerKeys();
  try {
    await command_(command, args);
  } finally {
    if (command !== "dashboard") await store.close();
    await flushEvents(); // #22: a job's events go before it exits
  }
}

async function command_(command: string | undefined, args: string[]): Promise<void> {
  switch (command) {
    case "db": {
      // db sync: seed the user's profile (from config.json, once) and every video from the run files.
      // db export: the MongoDB profile + settings → config.json.
      if (args[0] !== "sync" && args[0] !== "export") throw new Error("Usage: db sync | db export");
      if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI isn't set in backend/.env: profile and settings are in config.json");
      const opened = await openStore(store, process.env);
      try {
        const db = opened.db!;
        if (args[0] === "export") return console.log(`Wrote ${await exportConfig(db, ROOT)} from MongoDB (user ${db.info.user})`);
        console.log(opened.seeded ? `Profile + settings of ${db.info.user}: copied from config.json` : `Profile + settings of ${db.info.user}: already in MongoDB`);
        const n = await syncVideos(store, db);
        console.log(`Videos: ${n} synced · ${storageLine(db.info, await db.countVideos(db.info.user))}`);
      } finally {
        await store.close();
      }
      return;
    }
    case "status": {
      console.log(statusText(store, process.env));
      const db = await connectDb(process.env).catch((e: unknown) => (console.log(`Storage: ${e instanceof Error ? e.message : e}`), undefined));
      if (db === undefined) return;
      if (!db) return console.log(storageLine({ kind: "file", db: null, host: null, user: userIdOf(process.env) }));
      try {
        console.log(storageLine(db.info, await db.countVideos(db.info.user)));
      } finally {
        await db.close();
      }
      return;
    }
    case "plan": {
      const run = await runPipeline(PLAN, runId(args), deps);
      console.log(planReport(run));
      return;
    }
    case "run":
      const id = runId(args);
      await runPipeline(pipeOf(id), id, deps);
      return;
    case "step": {
      const name = args[0];
      if (!name || !agents.has(name))
        throw new Error(
          GADGET_PIPE.includes(name ?? "")
            ? `The "${name}" agent isn't built yet (see backlog.md)`
            : `Usage: step <name>, where <name> is one of: ${[...new Set([...agents.keys(), ...GADGET_PIPE])].join(", ")}`,
        );
      await runStep(name, currentRunId(), deps);
      return;
    }
    case "seed": {
      // Refresh my channel's Shorts first when YouTube is available, then record them as made.
      if (youtube.hasKey()) await research.measureMyChannel({ store, yt: youtube });
      else console.log("No YT_API_KEY: using the saved channel-stats.json");
      console.log(`Added ${strategy.seedMadeTopics(store)} of my Shorts to the content map as made.`);
      return;
    }
    case "tick": {
      // With MongoDB, the tick goes through every user (E14); each user's tick runs as its own child (SHORTS_TICK_ONE).
      if (opened?.db && !process.env.SHORTS_TICK_ONE) return tickAll(opened.db);
      // 1. My decisions from Telegram.
      const tg = telegramFromEnv();
      if (tg.configured()) {
        try {
          for (const line of await processUpdates(store, tg, new Date())) console.log(line);
        } catch (e) {
          console.log(`telegram: ${e instanceof Error ? e.message : e}`);
        }
      } else console.log("Telegram isn't set up: approve with `approve <eNN>`");
      // 2. A scheduled day: start its videos in the background, so this tick stays quick.
      const ops = store.cfg().ops;
      const running = liveLock(store.dataDir);
      if (running) console.log(`autorun: making ${running.date}'s videos (process ${running.pid})`);
      else if (due(new Date(), ops, lastAutorun(store.dataDir)) && !store.cfg().channel.trim()) console.log("autorun: connect YouTube first (Profile → Connect YouTube)");
      else if (due(new Date(), ops, lastAutorun(store.dataDir)) && busyJobs(ROOT) >= Math.max(1, Number.parseInt(process.env.JOBS_PARALLEL ?? "", 10) || 1))
        console.log("autorun: waits, another video is being made (the next tick starts it)");
      else if (due(new Date(), ops, lastAutorun(store.dataDir))) {
        const today = store.today();
        writeJSON(markerPath(store.dataDir), { date: today, started: new Date().toISOString() });
        const lock = spawnAutorun(ROOT, store.dataDir, today);
        console.log(`autorun: started ${today}'s videos (process ${lock.pid}), log: ${lock.log}`);
      }
      // 3. Resume runs from the last 3 days that are past the cover but not published, up to the last built step.
      for (const run of recentRuns(store, store.today(), 3).toReversed()) {
        const pipe = pipeOf(run.date);
        const missing = pipe.findIndex((s) => !agents.has(s));
        const steps = missing < 0 ? pipe : pipe.slice(0, missing);
        if (resumable(run) && steps.some((s) => !run.done.includes(s))) {
          try {
            await runPipeline(steps, run.date, deps);
          } catch (e) {
            // A video is being made right now; the next tick resumes this run.
            if (e instanceof Error && /Another run is in progress/.test(e.message)) console.log(`tick: ${run.date} waits, another run is in progress`);
            else throw e;
          }
        }
      }
      // S19.8: approved videos whose private copy on YouTube was skipped or failed.
      await publish.retryPrivate(recentRuns(store, store.today(), 3).toReversed());
      // 4. Stats of my posted videos that are due, verdicts and follow-ups.
      await checkStats();
      // 5. Videos done a day ago (rejected, or on YouTube): their files and MongoDB entry are deleted (E15).
      await expireVideos();
      // 6. Weekly cleanup.
      const marker = join(store.dataDir, "cleanup.json");
      const lastCleanup = (readJSON(marker, {}) as { at?: string }).at;
      // The shared video folder is cleaned by the owner's tick only (E14).
      if (store.dataDir === join(ROOT, "data") && cleanupDue(lastCleanup, Date.now())) runCleanup(false);
      return;
    }
    case "cleanup":
      runCleanup(args.includes("--dry-run"));
      return;
    case "autorun": {
      const date = args[0] === "--date" ? (args[1] ?? "") : args.length ? "" : store.today();
      if (!validDate(date)) throw new Error('Usage: autorun [--date YYYY-MM-DD]');
      const other = liveLock(store.dataDir);
      if (other && other.pid !== process.pid) throw new Error(`autorun is already making ${other.date}'s videos (process ${other.pid})`);
      if (!other) writeJSON(lockFile(store.dataDir), { pid: process.pid, date, log: "", started: new Date().toISOString() });
      try {
        const q = jobQuota(store, process.env, new Date());
        const room = q.remaining === null ? undefined : q.remaining;
        const r = await autorun(date, { store, make: makeVideo, log: (l) => console.log(l), now: () => new Date(), notify: (t) => deps.notify!(t), ...(room === undefined ? {} : { room }) });
        if (r.failed) process.exitCode = 1;
      } finally {
        releaseLock(store.dataDir);
      }
      return;
    }
    case "analytics":
      await checkStats();
      return;
    case "relayout": {
      // S22.7: a waiting video in the other layout: same script, voice and scenes; a new render, asked again.
      const [episode, layout] = args;
      if (!episode || !/^e\d{2,}$/.test(episode) || !isLayoutId(layout)) throw new Error(`Usage: relayout <eNN> <${LAYOUT_IDS.join("|")}>, e.g. relayout e04 desktop`);
      const run = relayoutLocally(store, episode, layout, new Date());
      await runPipeline(pipeOf(run.date), run.date, deps);
      return;
    }
    case "record": {
      // E32 (issue #16): an upload the API saved in recordings/incoming/<id>/ becomes a new video (it counts toward the
      // daily quota like any other): moved to recordings/<runId>/, then transcribed and animated over the voice.
      const r = parseRecordArgs(args);
      if (r.style && !isEditStyleId(r.style)) throw new Error(`--style is one of ${EDIT_STYLE_IDS.join(", ")}`);
      const incoming = join(store.dataDir, "recordings", "incoming", r.upload);
      const file = existsSync(incoming) ? readdirSync(incoming).find((f) => f.startsWith("source.")) : undefined;
      if (!file) throw new Error(`Upload ${r.upload} isn't there (uploads are kept for a day): upload the recording again`);
      const id = runId(["--new", ...(r.layout ? ["--layout", r.layout] : [])]);
      const dir = join(store.dataDir, "recordings", id);
      mkdirSync(dirname(dir), { recursive: true });
      renameSync(incoming, dir);
      const run = store.runState(id);
      run.recording = { file: join("recordings", id, file), name: r.name, language: r.language, bytes: statSync(join(dir, file)).size, uploadedAt: new Date().toISOString() } satisfies RecordingInfo;
      if (r.style) run.editing = { editing: r.style, captions: null }; // E31: this video's editing style
      run.reviewScript = false; // the words are the creator's own: nothing to review before the video
      run.save();
      await runPipeline(RECORD_PIPE, id, deps);
      return;
    }
    case "approve": {
      const episode = args[0];
      if (!episode || !/^e\d{2,}$/.test(episode)) throw new Error("Usage: approve <eNN>, e.g. approve e01");
      console.log(approveLocally(store, episode, "cli", new Date()));
      return;
    }
    case "draft": {
      // Upload an approved episode as a private draft (no publish time). Approving it is a separate, explicit step.
      const ep = args[0] ?? "";
      if (!/^e\d{2,}$/.test(ep)) throw new Error("Usage: draft <eNN>");
      const uploader = publish.uploaderFromEnv(store.dataDir);
      if (!uploader) throw new Error("YouTube isn't connected: press Connect YouTube (Profile), or run `npx tsx src/cli.ts login` on this computer");
      for (const line of await uploadDraft(store, ep, uploader, new Date())) console.log(line);
      return;
    }
    case "posted": {
      const [episode, link] = args;
      if (!episode || !/^e\d{2,}$/.test(episode) || !link) throw new Error("Usage: posted <eNN> <youtube link or id>");
      console.log(publish.recordPosted(store, episode, link));
      return;
    }
    case "login": {
      const token = await login({ clientId: process.env.YT_CLIENT_ID, clientSecret: process.env.YT_CLIENT_SECRET, dataDir: store.dataDir });
      console.log(`Signed in to YouTube (${token.scope.split(" ").length} permissions). Token saved to data/youtube-token.json`);
      return;
    }
    case "dashboard": {
      // --port <n> when 4788 is taken by another app.
      const i = args.indexOf("--port");
      const port = i >= 0 ? Number(args[i + 1]) : PORT;
      if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("--port needs a number from 1024 to 65535, e.g. --port 4788");
      // Login (E13): on with MongoDB + SMTP, else off (the line says why). With login, each email is its own user (E14).
      const login = loginFromEnv(process.env, opened?.db?.auth ?? null);
      const users = login.auth && opened?.db ? usersOf(opened.db) : undefined;
      // E54 (#217): due posts go out, checked every minute. Only the fake platform so far (MOCK_POSTING=true).
      if (users && opened?.db && sectionVisible("unifiedApp")) {
        const posts = opened.db.posts;
        const fake = fakeSender();
        const senders: Senders = process.env.MOCK_POSTING === "true" ? { youtube: fake, instagram: fake, linkedin: fake, x: fake } : realSenders(users, posts);
        // E54 (#223): the emails follow each pass, when email is set up.
        const smtp = mailSettings(process.env);
        // E57 (#236): numbers are looked for once an hour (each post is read once a day).
        const readers = realReaders(users);
        let read = 0;
        startPoster(async () => {
          const lines = await postDue(posts, await users.userIds(), senders, undefined, () => postingStopped(store.dataDir));
          if (Date.now() - read > 3_600_000) {
            read = Date.now();
            lines.push(...(await collectNumbers(posts, await users.userIds(), readers, new Date())));
          }
          if (!smtp) return lines;
          return [...lines, ...(await appMails(posts, await mailUsers(users, posts), smtpMailer(smtp), siteBase(process.env), new Date()))];
        });
      }
      process.env.AI_COST_FILE ??= join(ROOT, "data", "ai-cost.jsonl"); // E60: children inherit it
      await serve({ store, root: ROOT, env: process.env, ...(login.auth ? { auth: login.auth } : {}), ...(users ? { users } : {}), ...(users && opened?.db ? { linkedin: opened.db.linkedin, posts: opened.db.posts } : {}) }, port);
      console.log(`API: http://127.0.0.1:${port} (local only; Ctrl+C to stop). The dashboard is the frontend: run \`npm run dashboard\` in the repository root.`);
      console.log(login.line);
      if (eventsConfig(process.env)) {
        startEventTimer(); // #22: the API's own events (sign-ins, clones) go every 15 s
        console.log("New Relic: events on (NEW_RELIC_ACCOUNT_ID)");
      }
      if (users)
        console.log(
          process.env.OWNER_EMAIL?.trim()
            ? `Users: each login has its own channel; ${process.env.OWNER_EMAIL.trim()} is the owner (your data)`
            : "Users: each login has its own channel. Set OWNER_EMAIL in backend/.env to link your existing data to your login",
        );
      console.log(
        claudeLoginHere(process.env)
          ? "Claude: this computer's Claude login (running locally; the hosted site uses each user's own key)"
          : users
          ? "Keys: each user's own, from Set up (MongoDB, encrypted); the owner's too"
          : process.env.ANTHROPIC_API_KEY?.trim() ? "Claude: billed to ANTHROPIC_API_KEY" : "Claude: this computer's Claude login (set ANTHROPIC_API_KEY to bill an API key)",
      );
      return;
    }
    case "mail-test": {
      // One email, to check SMTP_USER and SMTP_PASS (the Gmail app password) before turning login on.
      const to = args[0] ?? "";
      const s = mailSettings(process.env);
      if (!s) throw new Error("Set SMTP_USER (your Gmail address) and SMTP_PASS (a Google app password) in backend/.env first");
      if (!to) throw new Error("Usage: mail-test <email>");
      await sendMail({ to, subject: "Shorts Agent: test email", text: "This is a test from Shorts Agent. Email works: login codes will arrive like this.\n" }, s);
      // E54 (#223): one of each of the app's emails too.
      for (const sample of sampleMails(to, siteBase(process.env))) await sendMail(sample, s);
      console.log(`Sent test emails to ${to} from ${s.user}`);
      return;
    }
    case "quota": {
      // E24: the owner's backup to Admin → Users (npm run quota -- set --email a@b.c --limit 3).
      const users = opened?.db && loginFromEnv(process.env, opened.db.auth).auth ? usersOf(opened.db) : null;
      console.log(await quotaCommand(args, users, store, process.env));
      return;
    }
    case "check-keys": {
      // E17: one cheap call per saved key (this user's job env), one line each; never a key's value.
      const yt = createAuth({ clientId: process.env.YT_CLIENT_ID, clientSecret: process.env.YT_CLIENT_SECRET, dataDir: store.dataDir });
      const { video, llm } = store.cfg();
      // Issue #87: one clone per language; the check looks at the first one saved at each provider.
      const clones = Object.fromEntries(Object.entries(video.clones).flatMap(([p, c]) => (Object.values(c ?? {})[0] ? [[p, Object.values(c ?? {})[0]!.id]] : [])));
      const checks = await checkKeys({
        env: process.env,
        provider: llm.provider,
        voice: { engine: video.engine, clones },
        faceless: findTemplate(store.cfg().template.id)?.visual.style === FACELESS,
        youtube: { connected: yt.loggedIn(), accessToken: () => yt.accessToken() },
      });
      console.log(keyReport(checks));
      return;
    }
    case "timings": {
      // S41.1 (E41): where the time goes, per step and sub-step, over the last runs (or one run: --run <id>).
      const one = args.includes("--run") ? args[args.indexOf("--run") + 1] : undefined;
      const n = Number(args.includes("--last") ? args[args.indexOf("--last") + 1] : 20);
      if (args.includes("--run") && !one) throw new Error("Usage: timings [--last 20] [--run <id>] [--json]");
      if (!Number.isInteger(n) || n < 1) throw new Error("--last needs a whole number, e.g. --last 20");
      const ids = one ? [one] : store.allRuns().slice(-n).reverse();
      const rep = timingsReport(ids.map((id) => store.runState(id)), TIMING_ORDER);
      console.log(args.includes("--json") ? JSON.stringify(rep, null, 2) : timingsText(rep));
      if (args.includes("--check")) {
        // S41.8: hold the runs to the targets in features.yml (performance); exit 1 when one is missed (nightly check).
        const misses = targetMisses(rep, features().performance);
        if (misses.length) {
          console.error(`Target missed: ${misses.join("; ")}`);
          process.exitCode = 1;
        } else console.log(rep.runs.length ? "All targets met." : "No timed runs to check.");
      }
      return;
    }
    case "telegram-id": {
      const tg = telegramFromEnv();
      if (!process.env.TELEGRAM_BOT_TOKEN) throw new Error("Add TELEGRAM_BOT_TOKEN to .env first (from @BotFather)");
      const chats = await tg.chats();
      if (!chats.length) console.log("No messages yet: send your bot any message on Telegram, then run this again.");
      for (const c of chats) console.log(`TELEGRAM_CHAT_ID=${c.id}   (${c.name})`);
      if (process.env.TELEGRAM_CHAT_ID) console.log(`.env has TELEGRAM_CHAT_ID=${process.env.TELEGRAM_CHAT_ID}`);
      return;
    }
    case "migrate-app": {
      // E61 (#263): old LinkedIn posts, videos, ideas and settings into the new app. Only counts, unless --yes (make a database backup first).
      if (!opened?.db) throw new Error("migrate-app needs MongoDB (MONGODB_URI)");
      const write = args.includes("--yes");
      const users = usersOf(opened.db);
      const ids = await users.userIds();
      const dir = opened.db.directory(userIdOf(process.env), process.env.OWNER_EMAIL?.trim().toLowerCase() || undefined);
      const line = (what: string, c: { old: number; copied: number; already: number }) => `${c.old} old ${what}, ${c.copied} ${write ? "copied" : "to copy"}, ${c.already} already there`;
      for (const r of await migrate(opened.db.linkedin, opened.db.posts, ids, write)) {
        console.log(`${r.user}: ${line("LinkedIn posts", r)}`);
        // No saved profile: nothing was made yet (and opening their store would save one).
        if (!(await dir.loadConfig(r.user))) continue;
        const u = await users.forId(r.user);
        const s = u.store;
        const c = await migrateUser(r.user, { runs: s.allRuns().map((id) => s.runState(id)), ideas: s.ideas.get(), config: s.rawCfg(), saveSettings: (app) => s.updateConfig((raw) => void (raw.app = app)) }, opened.db.posts, write);
        console.log(`${r.user}: ${line("videos", c.videos)}\n${r.user}: ${line("ideas", c.ideas)}\n${r.user}: settings ${c.settings}`);
      }
      console.log(write ? "Done. The old posts are unchanged." : "Nothing written. Back up the database, then run again with --yes.");
      return;
    }
    case "schedule":
    case "unschedule": {
      const cfg = store.cfg();
      const plan = { root: ROOT, node: process.execPath, tickMinutes: cfg.ops.tickMinutes, log: join(store.dataDir, "agent.log") };
      if (command === "unschedule") return void console.log(removeJobs(ROOT).join("\n"));
      if (args.includes("--print")) return void console.log(describeJobs(plan));
      console.log(installJobs(plan).join("\n"));
      const o = cfg.ops;
      console.log(`Tick every ${plan.tickMinutes} min, log: ${plan.log}`);
      console.log(
        o.mode === "scheduled"
          ? `Videos: ${o.days.join(", ")} at ${o.runAt} (this computer's clock), up to ${o.maxPerDay} a day from your ideas, else one AI-picked topic`
          : "Videos: on demand only (Create videos → Generate). Change it on the Create videos page.",
      );
      return;
    }
    case undefined:
    case "help":
    case "--help":
      console.log(HELP);
      return;
    default: {
      const story = LATER.get(command);
      throw new Error(story ? `"${command}" isn't built yet (story ${story})` : `Unknown command "${command}"\n${HELP}`);
    }
  }
}

try {
  await main(process.argv.slice(2));
} catch (e) {
  const text = e instanceof Error ? e.message : String(e);
  console.error(text);
  process.exitCode = 1;
  // Scheduled commands run unattended: say so on the phone too.
  const command = process.argv[2];
  if (command === "tick" || command === "run" || command === "plan" || command === "autorun") {
    const tg = telegramFromEnv();
    if (tg.configured()) {
      await tg.notify(`Shorts Agent "${command}" failed:
${text.slice(0, 400)}
Fix it, then: npx tsx src/cli.ts ${command}`).catch(() => {});
    }
  }
}
