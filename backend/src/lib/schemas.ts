import { appSettingsInputSchema } from "./appsettings.ts";
import { z } from "zod";
import { CLONE_LANGUAGE_CODES, migrateClones } from "./clonescripts.ts";
import { CAPTION_STYLE_IDS, DEFAULT_EDIT_STYLE, EDIT_STYLE_IDS } from "./editing.ts";
import { DEFAULT_LAYOUT, LAYOUT_IDS } from "./layouts.ts";
import { VISUAL_STYLE_IDS } from "./looks.ts";
import { CLONE_PROVIDERS, FISH_MODEL_IDS, isSarvamVoice, SARVAM_DEFAULT, VOICE_ENGINE_IDS } from "./voices.ts";

// ---------- config.json ----------
// Strict on purpose: a misspelled setting should fail loudly, not be ignored.

/** E16: the AI that does the text steps. E21: Gemini too; which ones are on comes from config/features.yml. */
export const PROVIDERS = ["claude", "openai", "gemini"] as const;
export type Provider = (typeof PROVIDERS)[number];
/** E23: who answered a call, for its cost line: the provider (left out for Claude), the model, and whether it was a fallback. */
export type CostWho = { provider?: Provider; model?: string; fallback?: boolean };
/** Used only when a stored config has no llm block; features.yml decides what actually runs (lib/features.ts resolve). */
export const DEFAULT_OPENAI_MODEL = "gpt-6-luna";
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export const configSchema = z.strictObject({
  channel: z.string(),
  handle: z.string(),
  /** From Connect YouTube (E14): the channel's picture (https) and id. */
  avatar: z.string().optional(),
  channelId: z.string().optional(),
  niche: z.string(),
  description: z.string(),
  audience: z.string(),
  /** The language of every new video (set from the dashboard's profile card). */
  language: z.enum(["english", "hinglish"]),
  research: z.strictObject({
    mode: z.enum(["api", "browser"]),
    showBrowser: z.boolean(),
    maxPages: z.int().positive(),
    searches: z.array(z.string()),
    channels: z.array(z.string()),
    lastN: z.int().positive(),
    maxSeconds: z.number().positive(),
    outlierMultiple: z.number().positive(),
    maxDiscover: z.int().nonnegative(),
    /** Searches only find Shorts published in the last this-many days ("trending" means recent). */
    recentDays: z.int().positive().default(180),
  }),
  script: z.strictObject({
    /** Video length; word and line limits are derived from it (scriptShape). */
    targetSeconds: z.int().min(10).max(170),
    /** Spoken pace per language, pauses between lines included, measured on the real voices. */
    wordsPerSecond: z.strictObject({ english: z.number().positive(), hinglish: z.number().positive() }),
    maxRewrites: z.int().nonnegative(),
  }),
  styles: z.array(z.strictObject({ name: z.string() })).min(1),
  video: z.strictObject({
    project: z.string(),
    /** "google" needs GOOGLE_TTS_API_KEY; "fish" (E18) needs its key and a cloned voice in `clones`; "sarvam" its key, and a clone when its voice is "clone"; without them Kokoro `kokoroVoice` is used. */
    engine: z.enum(VOICE_ENGINE_IDS),
    /** E18: the Fish Audio model (sent as its `model` header). */
    fishModel: z.enum(FISH_MODEL_IDS).default("s3-pro-free"),
    /**
     * E18: the user's cloned voices at each provider: only the provider's id and the dates (the recording is never kept).
     * Issue #87: one per recording language (`clones.fish["hi-IN"]`); an older single clone is read as its S18.7
     * language (none = English) by `migrateClones`.
     */
    clones: z
      .preprocess(
        migrateClones,
        z.partialRecord(
          z.enum(CLONE_PROVIDERS),
          z.partialRecord(z.enum(CLONE_LANGUAGE_CODES), z.strictObject({ id: z.string().min(1).max(200), at: z.string(), consentAt: z.string() })),
        ),
      )
      .default({}),
    /** What builds the MP4 from the scene plan. One today; the dashboard lists them so more can be added. */
    renderer: z.enum(["remotion"]).default("remotion"),
    /** E22: the layout (aspect ratio) of new videos; a video can override it when it's made. Missing = reel, as before. */
    layout: z.enum(LAYOUT_IDS).default(DEFAULT_LAYOUT),
    /** E31: the editing style of new videos (pacing, punch-ins, captions); "classic" = the engine off. */
    editStyle: z.enum(EDIT_STYLE_IDS).default(DEFAULT_EDIT_STYLE),
    /** E31: the caption style; null = the editing style's own. */
    captionStyle: z.enum(CAPTION_STYLE_IDS).nullable().default(null),
    /** E43: the look of the AI Faceless Story template's pictures. */
    visualStyle: z.enum(VISUAL_STYLE_IDS).default("dark_tech"),
    voice: z.string(),
    kokoroVoice: z.string(),
    /** The Google voice for Hinglish videos. */
    hinglishVoice: z.string(),
    /** S18.6: the Sarvam voice for English / Hinglish videos: a built-in bulbul:v4-flash voice, or "clone" (the user's cloned voice). */
    sarvamVoice: z.string().refine((v) => isSarvamVoice("english", v), "a Sarvam English voice or clone").default(SARVAM_DEFAULT.english),
    sarvamHinglishVoice: z.string().refine((v) => isSarvamVoice("hinglish", v), "a Sarvam Hindi voice or clone").default(SARVAM_DEFAULT.hinglish),
    maxFixRounds: z.int().nonnegative(),
  }),
  /** Where masters go: archive/<year>/<eNN>-<slug>/. Point it into a Google Drive synced folder to back up. */
  archive: z.strictObject({ root: z.string() }),
  publish: z.strictObject({
    platforms: z.array(z.string()),
    schedule: z.array(
      z.string().regex(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([01]\d|2[0-3]):[0-5]\d$/, 'expected a slot like "Mon 19:00"'),
    ),
    timezone: z.string(),
    notBefore: z.string().nullable(),
    requireApproval: z.boolean(),
    auditPassed: z.boolean(),
    madeForKids: z.boolean(),
  }),
  /** Unused since S19.6 (comment replies removed): accepted so profiles saved before then still load. */
  reply: z.unknown().optional(),
  analytics: z.strictObject({
    checkAfterDays: z.array(z.int().positive()),
    verdictDay: z.int().positive(),
    normalOverLast: z.int().positive(),
    hitMultiple: z.number().positive(),
    flopMultiple: z.number().positive(),
  }),
  models: z.strictObject({ text: z.string(), research: z.string(), video: z.string() }),
  // E16: which AI writes (the text steps). Video edits and the frame check always use Claude.
  // E21: geminiModel; the enums stay wide on purpose: a choice the feature config turns off is moved, never a load error.
  llm: z
    .strictObject({ provider: z.enum(PROVIDERS), openaiModel: z.string(), geminiModel: z.string().default(DEFAULT_GEMINI_MODEL) })
    .default({ provider: "claude", openaiModel: DEFAULT_OPENAI_MODEL, geminiModel: DEFAULT_GEMINI_MODEL }),
  // E28 (issue #26): the creator reviews (and may edit) each new video's script before its video is made.
  review: z.strictObject({ script: z.boolean().default(true) }).default({ script: true }),
  // E23 (issue #23): the channel category and the default video template (config/templates.yml); null = none picked.
  template: z
    .strictObject({ category: z.string().max(41).nullable(), id: z.string().max(41).nullable() })
    .default({ category: null, id: null }),
  limits: z.strictObject({ dailyUsd: z.number().positive().optional() }).optional(),
  // E24 (issue #25): the beta's daily video quota (lib/quota.ts). Global fields are read from the OWNER's settings only;
  // `daily`, `unlimited` and `resetAt` are each user's own, changed only by the owner (Admin → Users, `quota set`).
  quota: z
    .strictObject({
      /** Global: videos a day for anyone without their own limit; null = USER_DAILY_VIDEOS, else 1. */
      defaultDaily: z.int().min(0).max(1000).nullable().default(null),
      /** Global: where the day starts and ends (midnight). */
      timezone: z.string().min(1).max(60).default("Asia/Kolkata"),
      /** Global: a video that failed before it was made (an AI or server error) doesn't use up the day. */
      refundFailed: z.boolean().default(true),
      /** Global: who changed what, newest last (the last 200). */
      audit: z.array(z.strictObject({ at: z.string(), by: z.string(), user: z.string(), field: z.string(), from: z.string(), to: z.string() })).default([]),
      /** This user's own limit; null = the default. */
      daily: z.int().min(0).max(1000).nullable().default(null),
      /** This user has no limit (besides the owner, who never has one). */
      unlimited: z.boolean().default(false),
      /** "Reset today's usage": videos started before this time don't count. */
      resetAt: z.string().nullable().default(null),
    })
    .default({ defaultDaily: null, timezone: "Asia/Kolkata", refundFailed: true, audit: [], daily: null, unlimited: false, resetAt: null }),
  // E37 (issue #84): the owner's per-user model overrides (lib/overrides.ts), apart from the user's own choices. Written
  // only by /api/admin/overrides; ids are checked against features.yml there (a later-removed one is ignored on use).
  adminOverrides: z
    .strictObject({
      audio: z.strictObject({ provider: z.string().min(1).max(40), model: z.string().min(1).max(60), by: z.string().max(200), at: z.string() }).optional(),
      llm: z.strictObject({ provider: z.string().min(1).max(40), model: z.string().min(1).max(60), by: z.string().max(200), at: z.string() }).optional(),
    })
    .optional(),
  // E45 (#159): the new app's settings the user saved (lib/appsettings.ts fills in the rest).
  app: z.lazy(() => appSettingsInputSchema).optional(),
  ops: z.strictObject({
    runAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    tickMinutes: z.number().int().min(5).max(720),
    // on-demand: videos only when I press Generate. scheduled: the tick starts `autorun` on these days at runAt.
    mode: z.enum(["on-demand", "scheduled"]).default("scheduled"),
    days: z.array(z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])).default(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]),
    maxPerDay: z.number().int().min(1).max(10).default(3),
  }),
});
export type Config = z.infer<typeof configSchema>;

// ---------- Collections in data/ ----------
// Loose on purpose: reading then writing a collection must never drop fields
// it doesn't know about. Later stories add the fields their agents need.

export const hookBankSchema = z.array(
  z.looseObject({
    hook: z.string(),
    type: z.string(),
    source: z.string().optional(), // "Channel: original title", or "OUR HIT"
    sourceId: z.string().optional(), // the outlier's video id
    topic: z.string().optional(),
    views: z.number().optional(),
    multiple: z.number().optional(),
    added: z.string(),
  }),
);
export type HookBank = z.infer<typeof hookBankSchema>;

export const HOOK_TYPES = ["Story", "Myth", "Question", "Shock-number", "Personal-claim", "Challenge", "List"] as const;

export const TOPIC_STATUSES = ["idea", "proven", "today", "made", "remix"] as const;

export const contentMapSchema = z.array(
  z.looseObject({
    topic: z.string(),
    status: z.enum(TOPIC_STATUSES),
    proof: z.string().optional(),
    episode: z.string().optional(),
    added: z.string(),
    run: z.string().optional(), // for "today": the run that picked it
    was: z.enum(TOPIC_STATUSES).optional(), // for "today": the status to return to if another topic is picked
  }),
);
export type ContentMap = z.infer<typeof contentMapSchema>;
export type TopicStatus = (typeof TOPIC_STATUSES)[number];

export const lessonsSchema = z.array(z.looseObject({ lesson: z.string(), from: z.string(), date: z.string() }));
export type Lessons = z.infer<typeof lessonsSchema>;

/** One stats check of a posted video, at day 1/3/7/30. */
export const snapshotSchema = z.looseObject({
  day: z.int(),
  at: z.string(),
  views: z.number(),
  likes: z.number().optional(),
  comments: z.number().optional(),
  shares: z.number().optional(),
  subscribersGained: z.number().optional(),
  averageViewPercentage: z.number().optional(),
  source: z.enum(["analytics", "public"]), // public = Data API counts only (no login)
});
export type Snapshot = z.infer<typeof snapshotSchema>;

/** Day-3 (verdictDay) result of a posted video against my normal. */
export const verdictSchema = z.looseObject({
  kind: z.enum(["hit", "normal", "flop", "unknown"]), // unknown = no history to compare with yet
  day: z.int(),
  views: z.number(),
  median: z.number().nullable(),
  multiple: z.number().nullable(),
  basis: z.string(), // what the median was taken over
  at: z.string(),
});
export type Verdict = z.infer<typeof verdictSchema>;

export const postedSchema = z.array(
  z.looseObject({
    episode: z.string(),
    title: z.string(),
    topic: z.string().optional(),
    hook: z.string().optional(), // the opening line as shown
    hookTemplate: z.string().optional(), // the hook-bank template it came from
    hookType: z.string().optional(),
    style: z.string().optional(),
    youtubeId: z.string().optional(), // missing until an upload pack is posted by hand
    postAt: z.string().optional(),
    archive: z.string().optional(), // the episode's archive folder
    stats: z.array(snapshotSchema).optional(), // appended, never overwritten
    verdict: verdictSchema.optional(), // set once, at analytics.verdictDay
    followedUp: z.boolean().optional(), // remix / lesson / message done for the verdict
  }),
);
export type Posted = z.infer<typeof postedSchema>;

export const channelStatsSchema = z
  .looseObject({
    date: z.string(),
    median: z.number().nullable(), // null = new channel, no history yet
    shorts: z.array(
      z.looseObject({ id: z.string(), title: z.string(), views: z.number(), multiple: z.number().nullable() }),
    ),
  })
  .nullable(); // null = never measured
export type ChannelStats = z.infer<typeof channelStatsSchema>;

export const discoveredChannelsSchema = z.array(
  z.looseObject({
    channelId: z.string(),
    title: z.string(),
    handle: z.string().optional(),
    why: z.string(),
    found: z.string(),
    keep: z.boolean().optional(), // false = never scan again (set by research or by hand)
    median: z.number().nullable().optional(),
    /** Does it make Shorts in my genre? share = its recent titles that fit; checked against genre `genreHash`. */
    fit: z.object({ share: z.number(), labelled: z.int(), checked: z.string(), genreHash: z.string() }).optional(),
  }),
);
export type DiscoveredChannels = z.infer<typeof discoveredChannelsSchema>;

// ---------- ideas.json: the owner's video ideas, by date ----------
export const IDEA_STATUSES = ["queued", "making", "made", "failed", "skipped"] as const; // skipped: E24, the daily quota was used up
export const ideasSchema = z.array(
  z.object({
    id: z.string(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), // the day it should be made (local)
    text: z.string().min(1).max(300),
    status: z.enum(IDEA_STATUSES),
    added: z.string(),
    runId: z.string().optional(),
    episode: z.string().optional(),
    error: z.string().optional(),
    movedFrom: z.string().optional(), // the date it was planned for before the day's cap pushed it on
  }),
);
export type Ideas = z.infer<typeof ideasSchema>;
export type Idea = Ideas[number];

export const telegramOffsetSchema = z.looseObject({ offset: z.int().nonnegative() });
export type TelegramOffset = z.infer<typeof telegramOffsetSchema>;

// ---------- Step outputs in the run file ----------

export const outlierSchema = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string(),
  channel: z.string(),
  views: z.number(),
  channelNormal: z.number(),
  multiple: z.number(),
  /** Found by searching the owner's requested topic. */
  fromTopic: z.boolean().optional(),
});
export type Outlier = z.infer<typeof outlierSchema>;

// ---------- Claude outputs ----------

/** The user's genre, derived from their own channel (agents/genre.ts). */
export const genreSchema = z.object({
  genre: z.string(),
  topics: z.array(z.string()),
  excluded: z.array(z.string()),
  searches: z.array(z.string()),
});
export type Genre = z.infer<typeof genreSchema>;

/** data/genre.json: one built genre per user, rebuilt when its inputs change or it's a week old. */
export const genreFileSchema = z.array(
  genreSchema.extend({ user: z.string(), inputsHash: z.string(), genreHash: z.string(), builtAt: z.string() }),
);
export type GenreFile = z.infer<typeof genreFileSchema>;

/**
 * S40.2 (E40): the web research brief, as the AI returns it (prompts/research.md). `lib/brief.ts` cleans it in code:
 * sources without https or from social / video sites go, facts and myths without a kept source go, sources are ranked.
 * Dates are "YYYY", "YYYY-MM" or "YYYY-MM-DD", or "" when unknown.
 */
export const researchBriefSchema = z.object({
  topic: z.string().min(1),
  /** Trend mode only: why this topic now (one sentence); "" when the topic was given. */
  whyNow: z.string(),
  summary: z.string().min(1),
  facts: z.array(
    z.object({
      id: z.string().min(1),
      text: z.string().min(1),
      sourceIds: z.array(z.string()),
      date: z.string(),
      kind: z.enum(["fact", "number", "news", "expert", "example"]),
    }),
  ),
  sources: z.array(
    z.object({
      id: z.string().min(1),
      url: z.string(),
      title: z.string(),
      publisher: z.string(),
      date: z.string(),
      tier: z.int().min(1).max(4),
    }),
  ),
  timeline: z.array(z.object({ when: z.string(), what: z.string() })),
  angles: z.array(z.object({ id: z.string().min(1), title: z.string().min(1), hook: z.string().min(1), why: z.string() })),
  myths: z.array(z.object({ myth: z.string(), truth: z.string(), sourceIds: z.array(z.string()) })),
  openQuestions: z.array(z.string()),
  confidence: z.enum(["high", "medium", "low"]),
});
export type ResearchBriefRaw = z.infer<typeof researchBriefSchema>;

/** The brief as saved on the run (`run.research`): cleaned and ranked in code. */
export const researchBriefSavedSchema = researchBriefSchema.extend({
  mode: z.enum(["topic", "trend"]),
  facts: z.array(researchBriefSchema.shape.facts.element.extend({ dated: z.boolean() })),
  fresh: z.boolean(),
  /** How many facts / sources the code dropped (no source, not https, social or video site). */
  dropped: z.object({ facts: z.int(), sources: z.int() }),
  at: z.string(),
});
export type ResearchBrief = z.infer<typeof researchBriefSavedSchema>;

export const strategySchema = z.object({
  topic: z.string().min(1), // copied exactly from the content map, or a new one
  fromMap: z.boolean(),
  angle: z.string().min(1),
  twist: z.string().min(1),
  /** The one complete idea the viewer leaves with; the script's last line says it (S3.7). */
  takeaway: z.string().min(1),
  why: z.string().min(1),
});
export type Strategy = z.infer<typeof strategySchema>;

/** A run's saved topic: runs from before S3.7 have no takeaway. */
export const savedTopicSchema = strategySchema.extend({ takeaway: z.string().optional() });

export const scriptSchema = z.object({
  slug: z.string(),
  title: z.string(),
  lines: z.array(z.string()),
});
export type ScriptOutput = z.infer<typeof scriptSchema>;

/** E28 (issue #26): the monetization-safety classifier's answer (prompts/safety.md). */
/** S41.7 (E41, issue #94): what the AI scores (0–20 each) and 1–3 fixes. Pacing and the hook's timing are measured in code. */
export const viralityAiSchema = z.object({
  hook: z.number().int().min(0).max(20),
  clarity: z.number().int().min(0).max(20),
  emotion: z.number().int().min(0).max(20),
  shareability: z.number().int().min(0).max(20),
  fixes: z.array(z.string().min(1).max(200)).max(3),
});
export type ViralityAi = z.infer<typeof viralityAiSchema>;

/** S41.7 (E41, issue #94): three hook candidates for this video's topic, from the research brief. */
export const hookCandidatesSchema = z.object({
  hooks: z.array(z.object({ hook: z.string().min(10).max(240), type: z.string().min(1).max(40) })).length(3),
});

/** S41.7: each candidate scored 0–10 on curiosity, clarity and the opening (in the same order). */
export const hookScoresSchema = z.object({
  scores: z
    .array(z.object({ curiosity: z.number().int().min(0).max(10), clarity: z.number().int().min(0).max(10), opening: z.number().int().min(0).max(10) }))
    .length(3),
});

export const classificationSchema = z.object({
  sensitive: z.enum(["none", "medical", "financial", "legal", "other"]),
  givesAdvice: z.boolean(),
  distressing: z.boolean(),
  clickbait: z.boolean(),
  notes: z.array(z.string()).max(6),
});

export const factcheckSchema = z.object({
  pass: z.boolean(),
  flags: z.array(
    z.object({
      line: z.int(),
      claim: z.string(),
      problem: z.string(),
      fix: z.string(), // a full replacement line that is true
      severity: z.enum(["major", "minor"]),
    }),
  ),
  sources: z.array(z.object({ url: z.string(), supports: z.string() })),
});
export type Factcheck = z.infer<typeof factcheckSchema>;

export const metaSchema = z.object({
  title: z.string(),
  description: z.string(),
  hashtags: z.array(z.string()),
  tags: z.array(z.string()),
  pinnedComment: z.string(),
  coverLine: z.int(),
});
export type Meta = z.infer<typeof metaSchema>;

/** E34 (issue #46): the manual-upload text for YouTube and Instagram (prompts/downloadmeta.md). */
export const platformMetaSchema = z.object({
  youtube: z.object({ title: z.string(), description: z.string(), tags: z.array(z.string()) }),
  instagram: z.object({ caption: z.string(), hashtags: z.array(z.string()) }),
});

export const revisionSchema = z.object({
  lines: z.array(z.object({ line: z.int(), text: z.string() })),
});

export const helloSchema = z.object({ greeting: z.string().min(1), channelIdea: z.string().min(1) });
export type Hello = z.infer<typeof helloSchema>;

// ---------- Run file ----------
// Loose: each agent adds its own outputs (outliers, topic, script, ...).

export const runDataSchema = z.looseObject({
  date: z.string(), // the run id, e.g. "2026-12-03" or "2026-12-03-2"
  done: z.array(z.string()).default([]),
  current: z.string().nullable().default(null),
  /** S41.3: every step running now (several at once); `current` is the first of them. */
  running: z.array(z.string()).optional(),
  failed: z.string().nullable().default(null),
  log: z.array(z.string()).default([]),
  costUsd: z.number().default(0),
  costs: z.array(z.object({ step: z.string(), usd: z.number(), ms: z.number(), provider: z.enum(PROVIDERS).optional(), model: z.string().optional(), fallback: z.boolean().optional() })).default([]),
});
export type RunData = z.infer<typeof runDataSchema>;

export const remixSchema = z.object({
  hooks: z.array(z.object({ hook: z.string().min(1), type: z.enum(HOOK_TYPES) })).length(3),
});
export type Remix = z.infer<typeof remixSchema>;

export const lessonSchema = z.object({
  action: z.enum(["add", "refine"]),
  refines: z.int().positive().nullable(), // 1-based number of the lesson it replaces
  lesson: z.string().min(1),
  why: z.string().min(1),
});
export type LessonOutput = z.infer<typeof lessonSchema>;
