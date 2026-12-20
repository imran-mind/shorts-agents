// The dashboard's view of local data: one JSON object for /api/state. Pure reads, no YouTube calls.
import { safetyView } from "../lib/safety.ts";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { tokenFits } from "../lib/oauth.ts";
import { baseline, verdictSnapshot } from "../agents/analytics.ts";
import { approvalOf } from "../agents/approval.ts";
import { median } from "../lib/stats.ts";
import { publishSlot, slotLabel } from "../lib/schedule.ts";
import { timeLeftMs } from "../lib/eta.ts";
import { timingsReport } from "../lib/timings.ts";
import type { AppState } from "./types.ts";
import type { Posted } from "../lib/schemas.ts";
import type { Store } from "../lib/store.ts";
import { scriptShape } from "../lib/scriptCheck.ts";
import { LAYOUTS } from "../lib/layouts.ts";
import { captionStyleOptions, editStyleOptions, layoutOptions, LENGTH_PRESETS, VOICE_ENGINES, VOICES } from "../lib/settings.ts";
import { VISUAL_LOOKS } from "../lib/looks.ts";
import { CLONE_LANGUAGES } from "../lib/clonescripts.ts";
import { CLONE_MAX_SECONDS, CLONE_MIN_SECONDS, FISH_MODELS, SARVAM_VOICES } from "../lib/voices.ts";
import { ideasBetween } from "../lib/ideas.ts";
import { cloneLanguagesOn, modelFor, resolve } from "../lib/features.ts";
import { claudeLoginHere } from "../lib/llm.ts";
import { lastAutorun, liveLock, nextStart } from "../autorun.ts";

/** The run mode for the Create videos page, with when the next scheduled day starts. */
function scheduleOf(store: Store, now: Date) {
  const o = store.cfg().ops;
  const last = lastAutorun(store.dataDir);
  const next = nextStart(now, o, last);
  return { mode: o.mode, days: o.days, runAt: o.runAt, maxPerDay: o.maxPerDay, last: last ?? null, next: next ? next.toISOString() : null };
}

const weekBefore = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString().slice(0, 10);
};

export interface Connections {
  youtubeKey: boolean;
  youtubeLogin: boolean;
  telegram: boolean;
  googleVoice: boolean;
  /** E18: a key for each cloned-voice provider. */
  fishVoice: boolean;
  sarvamVoice: boolean;
  /** E43 */
  falImages: boolean;
}

export function connections(dataDir: string, env: NodeJS.ProcessEnv): Connections {
  return {
    youtubeKey: !!env.YT_API_KEY,
    // E19: connected = an app (own or the site's) and a token that app made.
    youtubeLogin: !!env.YT_CLIENT_ID && !!env.YT_CLIENT_SECRET && tokenFits(dataDir, env.YT_CLIENT_ID, env),
    telegram: !!env.TELEGRAM_BOT_TOKEN && !!env.TELEGRAM_CHAT_ID,
    googleVoice: !!env.GOOGLE_TTS_API_KEY,
    fishVoice: !!env.FISH_AUDIO_API_KEY,
    sarvamVoice: !!env.SARVAM_API_KEY,
    falImages: !!env.FAL_KEY,
  };
}


/** E16: what this month's runs cost, by AI (run ids start with the local date; old entries are Claude). */
export function spendThisMonth(store: Pick<Store, "allRuns" | "runState">, now: Date): { month: string; claude: number; openai: number; gemini: number } {
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const spend = { month, claude: 0, openai: 0, gemini: 0 };
  for (const id of store.allRuns()) {
    if (!id.startsWith(month)) continue;
    for (const c of store.runState(id).costs ?? []) if (c.step !== "images") spend[c.provider ?? "claude"] += c.usd;
  }
  for (const k of ["claude", "openai", "gemini"] as const) spend[k] = Math.round(spend[k] * 10_000) / 10_000;
  return spend;
}

/** The .env keys the Profile page shows (masked; Show asks /api/secret on this computer). */
export const SECRET_NAMES = ["YT_API_KEY", "YT_CLIENT_ID", "YT_CLIENT_SECRET", "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "GOOGLE_TTS_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "FISH_AUDIO_API_KEY", "SARVAM_API_KEY", "GEMINI_API_KEY", "FAL_KEY"] as const;
export type SecretName = (typeof SECRET_NAMES)[number];

/** "AIzaSyD…7Qx2" → "AIza••••••••7Qx2"; short values are all dots, so they never show. */
export function maskSecret(value: string): string {
  const v = value.trim();
  if (!v) return "";
  if (v.length < 12) return "•".repeat(8);
  return `${v.slice(0, 4)}${"•".repeat(8)}${v.slice(-4)}`;
}

/** What the Connections card shows: each key masked, and when the YouTube login was saved. */
export function secretsView(dataDir: string, env: NodeJS.ProcessEnv): { keys: { name: SecretName; set: boolean; masked: string }[]; loginAt: string | null } {
  const token = join(dataDir, "youtube-token.json");
  return {
    keys: SECRET_NAMES.map((name) => ({ name, set: !!env[name]?.trim(), masked: maskSecret(env[name] ?? "") })),
    loginAt: existsSync(token) ? statSync(token).mtime.toISOString() : null,
  };
}

/** One row of the channel section: a Short with its latest views and, once judged, its day-3 result. */
export interface ShortRow {
  episode: string | null; // null = made before Shorts Agent
  title: string;
  youtubeId?: string;
  postAt?: string;
  hookType?: string;
  style?: string;
  views: number | null; // latest snapshot
  multiple: number | null; // at the verdict day
  result: "hit" | "normal" | "flop" | "unknown" | "pending" | "scheduled" | "pack" | "before";
}

const latestViews = (p: Posted[number]) => (p.stats ?? []).toSorted((a, b) => a.day - b.day).at(-1)?.views ?? null;

export function shortRows(posted: Posted, channel: ReturnType<Store["channelStats"]["get"]>, now: Date): ShortRow[] {
  const mine = new Set(posted.flatMap((p) => (p.youtubeId ? [p.youtubeId] : [])));
  const before: ShortRow[] = (channel?.shorts ?? [])
    .filter((s) => !mine.has(s.id))
    .toReversed() // channel-stats lists newest first
    .map((s) => ({ episode: null, title: s.title, youtubeId: s.id, views: s.views, multiple: s.multiple, result: "before" }));
  const made: ShortRow[] = posted
    .toSorted((a, b) => Date.parse(a.postAt ?? "") - Date.parse(b.postAt ?? ""))
    .map((p) => ({
      episode: p.episode,
      title: p.title,
      youtubeId: p.youtubeId,
      postAt: p.postAt,
      hookType: p.hookType,
      style: p.style,
      views: latestViews(p),
      multiple: p.verdict?.multiple ?? null,
      result: p.verdict
        ? p.verdict.kind
        : !p.youtubeId
          ? "pack"
          : p.postAt && Date.parse(p.postAt) > now.getTime()
            ? "scheduled"
            : "pending",
    }));
  return [...before, ...made];
}

/** Average multiple per hook type or style, over judged videos, with how many videos. */
export function whatsWorking(posted: Posted, key: "hookType" | "style"): { k: string; avg: number; n: number }[] {
  const groups = new Map<string, number[]>();
  for (const p of posted) {
    const m = p.verdict?.multiple;
    const k = p[key];
    if (m === null || m === undefined || !k) continue;
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  return [...groups].map(([k, a]) => ({ k, avg: Math.round((a.reduce((s, x) => s + x, 0) / a.length) * 100) / 100, n: a.length })).sort((a, b) => b.avg - a.avg);
}

export interface Kpis {
  normal: { views: number | null; basis: string };
  subscribers28: number | null; // gained on my videos posted in the last 28 days (Analytics snapshots)
  checked: { n: number; hits: number; flops: number; normal: number };
  next: { label: string; note: string } | null;
}

export function kpis(store: Pick<Store, "cfg" | "posted" | "channelStats" | "allRuns" | "runState">, now: Date): Kpis {
  const cfg = store.cfg();
  const posted = store.posted.get();
  const rules = cfg.analytics;
  const base = baseline("", posted, store.channelStats.get(), rules);
  const recent = posted.filter((p) => p.postAt && now.getTime() - Date.parse(p.postAt) <= 28 * 86_400_000);
  const subs = recent.flatMap((p) => {
    const s = (p.stats ?? []).toSorted((a, b) => a.day - b.day).at(-1)?.subscribersGained;
    return s === undefined ? [] : [s];
  });
  const judged = posted.filter((p) => p.verdict && p.verdict.kind !== "unknown").slice(-rules.normalOverLast);
  const count = (k: string) => judged.filter((p) => p.verdict?.kind === k).length;

  // Next upload: the earliest future slot already taken, else the episode waiting for approval.
  const upcoming = posted.filter((p) => p.postAt && Date.parse(p.postAt) > now.getTime()).sort((a, b) => Date.parse(a.postAt ?? "") - Date.parse(b.postAt ?? ""))[0];
  let next: Kpis["next"] = null;
  if (upcoming?.postAt) next = { label: slotLabel(new Date(upcoming.postAt), cfg.publish.timezone), note: `${upcoming.episode}, ${upcoming.youtubeId ? "scheduled on YouTube" : "upload pack: upload by hand"}` };
  else {
    const waiting = store
      .allRuns()
      .toReversed()
      .map((id) => store.runState(id))
      .find((r) => approvalOf(r) && approvalOf(r)?.status !== "approved");
    if (waiting) next = { label: slotLabel(publishSlot(cfg.publish, posted, now), cfg.publish.timezone), note: `${String(waiting.episode)}, after you approve` };
  }
  return {
    normal: { views: base.median, basis: base.basis },
    subscribers28: subs.length ? subs.reduce((a, b) => a + b, 0) : null,
    checked: { n: judged.length, hits: count("hit"), flops: count("flop"), normal: count("normal") },
    next,
  };
}

/** What's waiting for me, in plain sentences. */
export function needsYou(store: Pick<Store, "cfg" | "posted" | "allRuns" | "runState">, conn: Connections, now: Date): string[] {
  const cfg = store.cfg();
  const out: string[] = [];
  const last = store.allRuns().at(-1);
  const run = last ? store.runState(last) : undefined;
  const a = run ? approvalOf(run) : undefined;
  if (run?.failed) out.push(`Run ${run.date} failed at ${run.failed}: see the run log, then press Run to resume`);
  if (a && a.status !== "approved") out.push(`${a.episode} v${a.version} is waiting for your approval${a.status === "edit" ? " (your edit is being made)" : a.status === "relayout" ? " (it is being made in the other layout)" : ""}`);
  for (const p of store.posted.get()) if (!p.youtubeId && p.postAt) out.push(`Upload ${p.episode} by hand from its upload pack, then run \`posted ${p.episode} <link>\``);
  for (const p of store.posted.get()) {
    if (p.verdict || !p.youtubeId || !p.postAt) continue;
    const day3 = new Date(Date.parse(p.postAt) + cfg.analytics.verdictDay * 86_400_000);
    if (day3 > now) out.push(`${p.episode} reaches day ${cfg.analytics.verdictDay} on ${slotLabel(day3, cfg.publish.timezone).split(",")[0]}; its result is added then`);
  }
  if (!cfg.publish.auditPassed) out.push("The YouTube API audit is still pending, so videos come as upload packs");
  if (!conn.telegram) out.push("Telegram isn't set up: review and approve videos in Video drafts (or with `approve <eNN>`)");
  if (!cfg.channel.trim()) out.push("Connect YouTube on your Profile page: your channel fills in, then videos can be made for it");
  else if (!conn.youtubeLogin) out.push("YouTube isn't connected: press Connect YouTube on your Profile page for uploads and Analytics");
  return out;
}

/**
 * S41.6: the step medians from the last 20 timed runs, for the time-left estimate. Cached by the run list, because
 * it reads up to 20 run files; a new run changes the list and so refreshes it.
 */
let stepMedians: { key: string; medians: Record<string, number>; basedOn: number } | null = null;
function recentMedians(store: Store): { medians: Record<string, number>; basedOn: number } {
  const ids = store.allRuns().slice(-20).reverse();
  const key = [store.dataDir, ...ids].join("|"); // per user: run ids are dates, so two users can have the same ones
  if (stepMedians?.key === key) return stepMedians;
  const rep = timingsReport(ids.map((id) => store.runState(id)), []);
  stepMedians = { key, medians: Object.fromEntries(rep.steps.map((s) => [s.step, s.medianMs])), basedOn: rep.runs.length };
  return stepMedians;
}

/** S41.6: "about N min left" for a run that is going (null when it isn't, or there are no timed runs to go by). */
export function timeLeftOf(store: Store, run: { running?: string[]; done: string[]; pipeline?: string[]; runningSince?: Record<string, number> } | null, now: Date): AppState["timeLeft"] {
  if (!run?.running?.length || !run.pipeline?.length) return null;
  const { medians, basedOn } = recentMedians(store);
  if (!basedOn) return null;
  const ms = timeLeftMs({ steps: run.pipeline, done: run.done, runningSince: run.runningSince ?? {}, medians, now: now.getTime() });
  return { minutes: Math.max(1, Math.ceil(ms / 60000)), basedOn };
}

/** Everything the page shows, for one run (default: the latest). */
export function dashboardState(store: Store, env: NodeJS.ProcessEnv, now: Date, date?: string) {
  const effective = resolve(store.cfg()); // E21: what runs, after the feature config
  const cfg = store.cfg();
  const runs = store.allRuns();
  const id = date && runs.includes(date) ? date : runs.at(-1);
  const run = id ? JSON.parse(JSON.stringify(store.runState(id))) : null; // plain data, no methods
  const timeLeft = timeLeftOf(store, run, now);
  if (run?.safety) run.safety = safetyView(run) ?? undefined; // E28: the checklist, not the classifier's raw notes
  const posted = store.posted.get();
  const conn = connections(store.dataDir, env);
  const channel = store.channelStats.get();
  const rows = shortRows(posted, channel, now);
  const views = rows.flatMap((r) => (r.views === null ? [] : [r.views]));
  const k = kpis(store, now);
  return {
    now: now.toISOString(),
    runs: runs.toReversed(),
    run,
    timeLeft,
    connections: conn,
    profile: {
      name: cfg.channel,
      handle: cfg.handle,
      avatar: cfg.avatar ?? null,
      niche: cfg.niche,
      description: cfg.description,
      audience: cfg.audience,
      format: (() => {
        const shape = scriptShape(cfg.script.targetSeconds, cfg.script.wordsPerSecond[cfg.language]);
        // E22: a 16:9 video isn't a Short; the reel line stays as it always read.
        const kind = cfg.video.layout === "reel" ? "explainer Short" : `explainer video, ${LAYOUTS[cfg.video.layout].ratio}`;
        return `≈${cfg.script.targetSeconds} s ${kind} (${shape.minWords}–${shape.maxWords} words), animated scenes, AI voice`;
      })(),
      language: cfg.language,
      targetSeconds: cfg.script.targetSeconds,
      lengths: [...LENGTH_PRESETS],
      voice: cfg.video.voice,
      hinglishVoice: cfg.video.hinglishVoice,
      voices: VOICES,
      engine: cfg.video.engine,
      engines: VOICE_ENGINES,
      fishModel: cfg.video.fishModel,
      fishModels: FISH_MODELS,
      sarvamVoice: cfg.video.sarvamVoice,
      sarvamHinglishVoice: cfg.video.sarvamHinglishVoice,
      sarvamVoices: SARVAM_VOICES,
      cloneLanguages: CLONE_LANGUAGES.filter((l) => cloneLanguagesOn().includes(l.code)), // issue #87: as features.yml lists them
      cloneSeconds: { min: CLONE_MIN_SECONDS, max: CLONE_MAX_SECONDS },
      // Issue #87: each provider's clones by language, with only the date (never the provider's id).
      clones: Object.fromEntries(
        Object.entries(cfg.video.clones).map(([p, byLang]) => [p, Object.fromEntries(Object.entries(byLang ?? {}).map(([l, c]) => [l, { at: c!.at }]))]),
      ),
      layout: cfg.video.layout,
      layouts: layoutOptions(),
      editStyle: cfg.video.editStyle,
      editStyles: editStyleOptions(),
      captionStyle: cfg.video.captionStyle,
      captionStyles: captionStyleOptions(),
      visualStyle: cfg.video.visualStyle,
      visualStyles: VISUAL_LOOKS,
      reviewScript: cfg.review.script,
      schedule: `${cfg.publish.schedule.join(", ")} (${cfg.publish.timezone})`,
      slots: cfg.publish.schedule,
      timezone: cfg.publish.timezone,
    },
    ai: {
      provider: effective.writer.provider,
      models: {
        claude: modelFor("writer", "claude", cfg.models.text),
        openai: modelFor("writer", "openai", cfg.llm.openaiModel),
        gemini: modelFor("writer", "gemini", cfg.llm.geminiModel),
      },
      spend: spendThisMonth(store, now),
      missing: null as string | null,
      claudeLogin: claudeLoginHere(env),
    },
    rules: { hit: cfg.analytics.hitMultiple, flop: cfg.analytics.flopMultiple, verdictDay: cfg.analytics.verdictDay },
    kpis: k,
    channel: {
      normal: k.normal.views ?? median(views),
      rows,
      byHook: whatsWorking(posted, "hookType"),
      byStyle: whatsWorking(posted, "style"),
      measured: channel?.date ?? null,
    },
    needs: needsYou(store, conn, now),
    today: store.today(),
    secrets: secretsView(store.dataDir, env),
    storage: store.storage(),
    schedule: scheduleOf(store, now),
    autorun: liveLock(store.dataDir),
    // The owner's ideas from a week ago to 6 weeks ahead (the Create videos page).
    ideas: ideasBetween(store.ideas.get(), weekBefore(store.today()), 49),
    stores: {
      hookBank: store.hookBank.get().toReversed().slice(0, 30),
      hookBankCount: store.hookBank.get().length,
      contentMap: store.contentMap.get(),
      lessons: store.lessons.get(),
      posted: posted.map((p) => ({ ...p, verdictViews: verdictSnapshot(p.stats, cfg.analytics.verdictDay)?.views ?? null })),
    },
  };
}
export type DashboardState = ReturnType<typeof dashboardState>;
