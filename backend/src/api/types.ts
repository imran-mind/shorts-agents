// The API contract: every request and response the dashboard exchanges with the backend.
// The frontend imports this file as types only, so it must stay self-contained: no imports, no Node or Zod types.
// test/contract.test.ts checks at compile time that the backend's real values still fit these types.
// Change a route → change this file, the server, the frontend client and the API tests together (architecture.md).

// ---------- Shared ----------

/** Every error response: what went wrong and what to do. */
export interface ApiError {
  error: string;
}
/** Every write that succeeds with a human message. */
export interface ApiMessage {
  message: string;
}
/** Writes must send this header; a browser can't send it cross-site without CORS approval. */
export const DASHBOARD_HEADER = "x-shorts-dashboard";

export type Weekday = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";
export type Language = "english" | "hinglish";
export type ApprovalStatus = "asked" | "edit-asked" | "edit" | "approved" | "retry" | "relayout" | "rejected";
export type SecretName = "YT_API_KEY" | "YT_CLIENT_ID" | "YT_CLIENT_SECRET" | "TELEGRAM_BOT_TOKEN" | "TELEGRAM_CHAT_ID" | "GOOGLE_TTS_API_KEY" | "ANTHROPIC_API_KEY" | "OPENAI_API_KEY" | "FISH_AUDIO_API_KEY" | "SARVAM_API_KEY" | "GEMINI_API_KEY" | "FAL_KEY";
/** E16: the keys a user saves for themselves (Set up). */
export type UserKeyName = "YT_CLIENT_ID" | "YT_CLIENT_SECRET" | "YT_API_KEY" | "ANTHROPIC_API_KEY" | "OPENAI_API_KEY" | "TELEGRAM_BOT_TOKEN" | "TELEGRAM_CHAT_ID" | "GOOGLE_TTS_API_KEY" | "FISH_AUDIO_API_KEY" | "SARVAM_API_KEY" | "GEMINI_API_KEY" | "FAL_KEY";
/** E18: the providers that clone the user's own voice. */
export type CloneProvider = "fish" | "sarvam";
export type Provider = "claude" | "openai" | "gemini";
/**
 * E16: which AI writes (the text steps) and this month's spend by AI. E21: what actually runs, after the feature config
 * (a turned-off choice already shows its default); the options themselves come from GET /api/config/public.
 */
export interface AiView {
  provider: Provider;
  /** The model each writer would use. */
  models: Record<Provider, string>;
  spend: { month: string; claude: number; openai: number; gemini: number };
  /** What's missing before videos can be made, e.g. "Add your OpenAI API key in Set up"; null = ready. */
  missing: string | null;
  /** Running locally (`npm run dashboard`): Claude uses this computer's Claude login, not an API key. Never on the hosted site. */
  claudeLogin: boolean;
}
export type Command = "plan" | "run" | "tick" | "login" | "telegram-id" | "check-keys" | "relayout" | "record";

// ---------- GET /api/state ----------

export interface Storage {
  kind: "mongodb" | "file";
  db: string | null;
  host: string | null;
  user: string;
}

export interface Connections {
  youtubeKey: boolean;
  youtubeLogin: boolean;
  telegram: boolean;
  googleVoice: boolean;
  /** E18: a key for each cloned-voice provider. */
  fishVoice: boolean;
  sarvamVoice: boolean;
  /** E43: a fal.ai key for the AI Faceless Story's pictures. */
  falImages: boolean;
}

/** S40.2: the web research brief, cleaned in code (sources https only, ranked by tier 1 official … 4 blog). */
export interface ResearchBriefView {
  mode: "topic" | "trend";
  topic: string;
  whyNow: string;
  summary: string;
  facts: { id: string; text: string; sourceIds: string[]; date: string; kind: "fact" | "number" | "news" | "expert" | "example"; dated: boolean }[];
  sources: { id: string; url: string; title: string; publisher: string; date: string; tier: number }[];
  timeline: { when: string; what: string }[];
  angles: { id: string; title: string; hook: string; why: string }[];
  myths: { myth: string; truth: string; sourceIds: string[] }[];
  openQuestions: string[];
  confidence: "high" | "medium" | "low";
  fresh: boolean;
  dropped: { facts: number; sources: number };
  at: string;
}

export interface Approval {
  episode: string;
  version: number;
  status: ApprovalStatus;
  channel: "telegram" | "local";
  askedAt?: string;
  decidedAt?: string;
  by?: "telegram" | "cli" | "dashboard" | "config";
  editRequest?: string;
  history: { version: number; status: ApprovalStatus; at: string; note?: string }[];
}

/** S41.7 (E41, issue #94): the virality score: the total (0–100), the five parts (0–20 each) and 1–3 fixes. Guidance only. */
export interface ViralityView {
  total: number;
  parts: { hook: number; pacing: number; clarity: number; emotion: number; shareability: number };
  fixes: string[];
}

/** A run file as the dashboard sees it. Step outputs are optional: a step fills its own. */
export interface RunView {
  date: string;
  done: string[];
  current: string | null;
  /** S41.3: every step running now (several at once); `current` is the first of them. Older runs have none. */
  running?: string[];
  failed: string | null;
  log: string[];
  costUsd: number;
  costs: { step: string; usd: number; ms: number }[];
  timing?: Record<string, { started: string; ms: number }>;
  episode?: string;
  requestedTopic?: string;
  /** S40.1: the creator's genre (research). Older runs also have `outliers` (other channels' Shorts, no longer searched). */
  genre?: string;
  /** S40.2: the web research brief the topic and fact check are built from (none on older runs or when it failed). */
  research?: ResearchBriefView;
  outliers?: { id: string; url?: string; title: string; channel?: string; views?: number; multiple?: number }[];
  offTopic?: unknown[];
  hooks?: { hook: string; type: string }[];
  topic?: { topic: string; angle?: string; twist?: string; why?: string; fromMap?: boolean };
  script?: { slug: string; title: string; lines: string[]; hook?: string; hookType?: string; words?: number };
  factcheck?: { pass: boolean; rounds?: number; flags?: { line: number; claim: string; problem: string; fix: string; severity: "major" | "minor" }[]; sources?: { url: string; supports?: string }[]; rewrites?: unknown[] };
  style?: string;
  video?: { episode?: string; slug?: string; style?: string; mood?: string; music?: string | null; duration?: number; scenes?: string[]; sheet?: string; /** E43: the AI faceless story's pictures. */ images?: { from: number; to: number; prompt: string; file: string }[] };
  /** E43: how the pictures were made: placeholders (mock) or fal.ai, and what they cost. */
  images?: { mock: boolean; made: number; usd: number; reused: { job: number; why: string }[] };
  framecheck?: { rounds?: { round: number; verdict: string; notes?: string }[] };
  render?: { mp4?: string; mb?: number; sheet?: string };
  meta?: { title: string; description?: string; hashtags?: string[]; tags?: string[]; pinnedComment?: string; cover?: string; coverLine?: number };
  approval?: Approval;
  draft?: { youtubeId: string; at: string; thumbnail: boolean };
  publish?: { mode: "upload" | "pack"; postAt: string; archive: string; pack?: string; youtubeId?: string; thumbnail?: boolean; notified?: boolean };
  /** E28: the creator's own angle (Create → Your angle). */
  angle?: string;
  /** E28: the script review: waiting for the creator, or approved (with how much they changed). */
  review?: { status: "waiting" | "approved"; at: string; editedPct?: number };
  /** E28: the Monetization Safety check. */
  safety?: SafetyView;
  /** S41.7: the virality score (guidance only). */
  virality?: ViralityView;
  /** E38: a 3D Gadget Showcase: the gadget, the specs found (with sources) and the ones the creator featured. */
  gadget?: GadgetView;
  [step: string]: unknown;
}

// ---------- E28: monetization-safe content (issue #26) ----------

export type SafetyVerdict = "safe" | "review" | "high";
/** One line of the safety checklist: ok ✅, warn ⚠️ or risk ⛔, with a fix. */
export interface SafetyFactor {
  id: string;
  level: "ok" | "warn" | "risk";
  text: string;
  fix?: string;
}
export interface SafetyView {
  verdict: SafetyVerdict;
  factors: SafetyFactor[];
  similarity?: { score: number; closest: { runId: string; title: string; score: number } | null; similarCount: number; repeats: string[] };
  disclosure?: { required: boolean; reasons: string[] };
  at?: string;
}
/** POST /api/review?run=<runId>: approve the script (edited lines optional) → 202 ApiMessage; the video is made. */
export interface ReviewBody {
  lines?: string[];
}
/** GET /api/health: the channel as YouTube sees it, from the last 30 days of videos (guidance only). */
export interface ChannelHealth {
  days: number;
  videos: number;
  perDay: number;
  /** 0–100, the average similarity score of checked videos; null when none was checked. */
  avgSimilarity: number | null;
  /** 0–100: videos with the creator's angle or a reviewed script. */
  humanInputPct: number;
  /** 0–100: videos rated High risk. */
  highRiskPct: number;
  safePct: number;
  /** Plain warnings ("Posting many similar videos daily can risk monetization…"). */
  warnings: string[];
  /** The most common reasons for warnings, most frequent first. */
  topRisks: { text: string; count: number }[];
}

export interface Profile {
  name: string;
  handle: string;
  /** The channel's picture (https), once YouTube is connected (E14). */
  avatar: string | null;
  niche: string;
  description: string;
  audience: string;
  format: string;
  language: Language;
  targetSeconds: number;
  lengths: number[];
  voice: string;
  hinglishVoice: string;
  voices: { english: readonly string[]; hinglish: readonly string[] };
  engine: string;
  engines: readonly { id: string; label: string }[];
  /** E18: the Fish Audio model and the models offered; the user's cloned voices (dates only, never the provider's id). */
  fishModel: string;
  fishModels: readonly { id: string; label: string }[];
  /** Issue #87: one clone per recording language at each provider. */
  clones: Partial<Record<CloneProvider, Partial<Record<CloneLanguageCode, { at: string }>>>>;
  /** S18.6: the Sarvam voice per video language ("clone" = the user's cloned voice) and Sarvam's built-in voices for each. */
  sarvamVoice: string;
  sarvamHinglishVoice: string;
  sarvamVoices: { english: readonly string[]; hinglish: readonly string[] };
  /** S18.7: the recording languages, each with what to read aloud to clone the voice. */
  cloneLanguages: readonly CloneLanguage[];
  /** E18: how long the recording must be, in seconds. */
  cloneSeconds: { min: number; max: number };
  /** E22: the default layout of new videos, and every layout on offer (the settings cards and the per-video toggle). */
  layout: VideoLayoutId;
  layouts: readonly VideoLayoutOption[];
  /** E31: the editing style and caption style of new videos (null = the style's own), and the options. */
  editStyle: EditStyleId;
  editStyles: readonly EditStyleOption[];
  captionStyle: CaptionStyleId | null;
  captionStyles: readonly { id: CaptionStyleId; label: string }[];
  /** E43: the look of the AI Faceless Story's pictures, and the choices. */
  visualStyle: string;
  visualStyles: readonly { id: string; label: string }[];
  /** E28: new videos from Create wait for the creator's script review. */
  reviewScript: boolean;
  schedule: string;
  slots: string[];
  timezone: string;
}

export interface Kpis {
  normal: { views: number | null; basis: string };
  subscribers28: number | null;
  checked: { n: number; hits: number; flops: number; normal: number };
  next: { label: string; note: string } | null;
}

export interface ShortRow {
  episode: string | null;
  title: string;
  youtubeId?: string;
  postAt?: string;
  hookType?: string;
  style?: string;
  views: number | null;
  multiple: number | null;
  result: "hit" | "normal" | "flop" | "unknown" | "pending" | "scheduled" | "pack" | "before";
}

export interface Snapshot {
  day: number;
  at: string;
  views: number;
  likes?: number;
  comments?: number;
  averageViewPercentage?: number;
  source: "analytics" | "public";
}

export interface PostedView {
  episode: string;
  title: string;
  topic?: string;
  hook?: string;
  hookType?: string;
  style?: string;
  youtubeId?: string;
  postAt?: string;
  archive?: string;
  stats?: Snapshot[];
  verdict?: { kind: "hit" | "normal" | "flop" | "unknown"; day: number; views: number; median: number | null; multiple: number | null; basis: string; at: string };
  verdictViews: number | null;
  /** The remix / lesson for the verdict is done. */
  followedUp?: boolean;
}

export interface Idea {
  id: string;
  date: string;
  text: string;
  /** skipped (E24): its scheduled day came after the daily video quota was used up (error: "daily_quota_exceeded"). */
  status: "queued" | "making" | "made" | "failed" | "skipped";
  added: string;
  runId?: string;
  episode?: string;
  error?: string;
  movedFrom?: string;
}

export interface ScheduleView {
  mode: "on-demand" | "scheduled";
  days: Weekday[];
  runAt: string;
  maxPerDay: number;
  /** The day autorun last ran (YYYY-MM-DD). */
  last: string | null;
  next: string | null;
}

export interface Job {
  cmd: string;
  pid?: number;
  started: string;
  log: string;
  topic?: string;
}

export interface AppState {
  now: string;
  runs: string[];
  run: RunView | null;
  /** S41.6: about how many minutes the running video has left (null when nothing runs or there's no history yet). */
  timeLeft: { minutes: number; basedOn: number } | null;
  connections: Connections;
  profile: Profile;
  rules: { hit: number; flop: number; verdictDay: number };
  kpis: Kpis;
  channel: {
    normal: number | null;
    rows: ShortRow[];
    byHook: { k: string; avg: number; n: number }[];
    byStyle: { k: string; avg: number; n: number }[];
    measured: string | null;
  };
  needs: string[];
  today: string;
  /** The owner sees the app keys; another user only the keys they saved themselves (E14). */
  secrets: { keys: { name: SecretName; set: boolean; masked: string }[]; loginAt: string | null };
  /** S14.9: whether this user uses their own Google app, and the redirect URI their OAuth client needs (added by the server). */
  google?: GoogleApp;
  ai: AiView;
  /** Where profile, settings and videos live: MongoDB (host without credentials) or config.json. */
  storage: Storage;
  schedule: ScheduleView;
  autorun: { pid: number; date: string; log: string; started: string } | null;
  ideas: Idea[];
  stores: {
    hookBank: { hook: string; type: string; source?: string; topic?: string; views?: number; multiple?: number; added: string }[];
    hookBankCount: number;
    contentMap: { topic: string; status: string; proof?: string; episode?: string; added: string }[];
    lessons: { lesson: string; from: string; date: string }[];
    posted: PostedView[];
  };
  job: Job | null;
  last: { cmd: string; code: number | null; ended: string; log: string } | null;
  /** E17: this user's video waiting for the server (place 1 = next), or null. */
  waiting: Waiting | null;
  /** E17/E24: this user's daily video quota (limit null: unlimited, the owner). */
  dailyVideos: DailyQuota;
  /** E21: the real YouTube connection (a token refresh, checked at most every 15 minutes) for the Profile badge. */
  youtube: { status: YouTubeStatus };
  /** #125: the Instagram connection (null when the section is off). Never the token. */
  instagram: InstagramStatusView | null;
}

/** #125: connected = a profile call worked; reconnect = Instagram refused the token; unreachable = couldn't check just now. */
export interface InstagramStatusView {
  status: "connected" | "reconnect" | "none" | "unreachable";
  username: string | null;
  avatar: string | null;
}

/** E21: connected = a refresh just worked with every permission; reconnect = Google refused it; none = not connected. */
export type YouTubeStatus = "connected" | "reconnect" | "none";

/** E17: a video in the line for the shared server. */
export interface Waiting {
  cmd: string;
  place: number;
  since: string;
  topic?: string;
}

// ---------- GET /api/log?source=&since= ----------

export interface LogChunk {
  text: string;
  next: number;
  reset: boolean;
  live: boolean;
  source: string;
  title: string;
  started?: string;
}

// ---------- GET /api/drafts?month= ----------

export type DraftStatus = "ready" | "waiting" | "edit-asked" | "editing" | "retrying" | "switching" | "approved" | "rejected" | "private" | "scheduled" | "on-youtube";

/** E22: a video layout (aspect ratio). Keep in step with LAYOUT_IDS in lib/layouts.ts (this file has no imports). */
export type VideoLayoutId = "reel" | "desktop";
/** E22: a layout as the dashboard shows it. */
export interface VideoLayoutOption {
  id: VideoLayoutId;
  label: string;
  ratio: string;
  width: number;
  height: number;
  frame: "phone" | "monitor";
  platforms: readonly string[];
}

/** E31: an editing style (pacing, punch-ins, captions). Keep in step with EDIT_STYLE_IDS in lib/editing.ts. */
export type EditStyleId = "classic" | "clean" | "energetic" | "cinematic" | "storytelling";
/** E31: a caption style. Keep in step with CAPTION_STYLE_IDS in lib/editing.ts. */
export type CaptionStyleId = "box" | "pop" | "karaoke" | "outline";
export interface EditStyleOption {
  id: EditStyleId;
  label: string;
  blurb: string;
}

export interface DraftItem {
  episode: string;
  runId: string;
  date: string;
  title: string;
  cover: string | null;
  mp4: string;
  seconds: number | null;
  costUsd: number;
  makeMs: number | null;
  estimated: boolean;
  version: number;
  status: DraftStatus;
  youtubeId: string | null;
  postAt: string | null;
  /** E15: when the video's files were deleted (one day after it was rejected or reached YouTube); null while kept. */
  deleted: string | null;
  /** E22: the video's layout (videos made before layouts: "reel"). */
  layout: VideoLayoutId;
  /** E23: the name of the template it was made with; null before templates. */
  template?: string | null;
  /** E28: the Monetization Safety check (null for videos from before it). */
  safety?: SafetyView | null;
  /** S41.7: the virality score on the draft card (null for videos from before it). */
  virality?: ViralityView | null;
  /** E23: each step's cost and the model that did it ("Haiku 5.5"; null on older runs); fallback = another AI answered. */
  costs: { step: string; usd: number; model: string | null; fallback: boolean }[];
  /** E23: the AI chosen on Create for this video ("Gemini · Gemini 3.5 Flash-Lite"); null = the user's AI settings. */
  writer: string | null;
  /** E33: how many times it was retried (the cost includes every attempt). */
  retries?: number;
  /** E34 (issue #46): when it was first downloaded (the "Downloaded" badge); null when never. */
  downloaded?: string | null;
  /** #129: the Instagram publish of this video; null when it was never sent there. */
  instagram?: InstagramPublishView | null;
}

/** #129: one platform's publish on a draft card. A failed one says why and whether Retry can help. */
export interface InstagramPublishView {
  status: "queued" | "publishing" | "published" | "failed";
  permalink: string | null;
  error: string | null;
  retryable: boolean;
}

export interface DraftsMonth {
  month: string;
  items: DraftItem[];
  days: Record<string, number>;
  latest: string | null;
}

// ---------- Writes (POST) ----------

/** POST /api/cmd?c=<Command> → 202 { started, queued? } (queued: the place in the line, E17) · 409 while this user's job runs. */
export interface CommandStarted {
  started: string;
  queued?: number;
}
/** POST /api/queue/cancel → 200 ApiMessage · 400 when nothing is waiting (E17). */
/** POST /api/generate → 202 ApiMessage (+ queued: the place in the line, E17) · 409 while this user's job runs. */
export interface GenerateBody {
  prompt?: string;
  /** E22: this video's layout; omitted = the user's default (Video settings). */
  layout?: VideoLayoutId;
  /** E23: the AI that writes this video (an enabled writer model, /api/config/public); omitted = the user's AI settings. */
  writer?: { provider: string; model: string };
  /** E23: this video's template (Create → Template → Change); omitted = the user's default. */
  template?: string;
  /** E42 (issue #112): the creator's own script (Create → Use my own script): its words are the script. Replaces the prompt. */
  ownScript?: { text: string; title?: string; language?: "english" | "hinglish" };
  /** E28: the creator's own angle: an opinion, experience or story the script is built around (≤ 600 characters). */
  angle?: string;
  /** E38: the gadget, for the 3D Gadget Showcase template (required with it). */
  gadget?: GadgetBody;
}
/** E38 (issue #89): a 3D Gadget Showcase's input (Create, when its template is picked). */
export interface GadgetBody {
  /** The gadget's name or model ("Pixel 11 Pro"), 2–80 characters. */
  name: string;
  /** What to focus on ("camera", "battery", "gaming"). */
  focus?: string;
  /** Who it's for. */
  audience?: string;
  /** Product images uploaded with POST /api/gadget/image (1–5, front first). */
  images?: string[];
}
/** POST /api/gadget/image (the raw PNG, JPEG or WebP as the body, ≤ 8 MB) → 201. */
export interface GadgetImageResult {
  id: string;
}
export type SpecArea = "camera" | "display" | "battery" | "chip" | "body" | "ports" | "audio" | "other";
export interface GadgetSpecView {
  name: string;
  value: string;
  area: SpecArea;
  /** The https page the value was read on ("" for one the creator typed). */
  source: string;
}
export interface GadgetView {
  name: string;
  focus?: string;
  audience?: string;
  images?: string[];
  kind?: "phone" | "laptop" | "earbuds" | "watch" | "tablet" | "other";
  product?: string;
  /** false: no reliable specs were found; the creator enters them. */
  found?: boolean;
  note?: string;
  specs?: GadgetSpecView[];
  featured?: GadgetSpecView[];
  review?: { status: "waiting" | "approved"; at: string };
}
/** POST /api/specs/review?run= → 202 ApiMessage: the 4–8 specs to feature, in order; the video then goes on. */
export interface SpecReviewBody {
  featured: GadgetSpecView[];
}
/** POST /api/approve?ep= */
export interface ApproveResult extends ApiMessage {
  tick: string;
}
/** POST /api/relayout?ep=eNN (S22.7) → 202 ApiMessage (+ queued) · 400 when it can't switch now · 409 while a job runs. */
export interface RelayoutBody {
  layout: VideoLayoutId;
}
/** POST /api/reject?ep= */
export interface RejectBody {
  reason?: string;
}
/** POST /api/ideas (add), ?action=edit|delete&id= */
export interface IdeaAddBody {
  date: string;
  text: string;
}
export interface IdeaEditBody {
  text: string;
}
/** POST /api/schedule: any of these. */
export interface ScheduleBody {
  mode?: "on-demand" | "scheduled";
  days?: Weekday[];
  runAt?: string;
  maxPerDay?: number;
}
/** POST /api/settings: any of these. */
export interface SettingsBody {
  language?: Language;
  targetSeconds?: number;
  voice?: string;
  hinglishVoice?: string;
  engine?: string;
  /** E18: the Fish Audio model. */
  fishModel?: string;
  /** S18.6: the Sarvam voice for English / Hinglish videos: a built-in voice id or "clone". */
  sarvamVoice?: string;
  sarvamHinglishVoice?: string;
  /** E22: the default layout of new videos. */
  layout?: VideoLayoutId;
  /** E31: the editing style and caption style of new videos (null = the editing style's own captions). */
  editStyle?: EditStyleId;
  captionStyle?: CaptionStyleId | null;
  /** E43: the look of the AI Faceless Story's pictures. */
  visualStyle?: string;
  /** E16: which AI does the text steps, and its model. */
  provider?: Provider;
  claudeModel?: string;
  openaiModel?: string;
  /** E21: Gemini's model, and the Claude model that builds the video. A turned-off choice → 400. */
  geminiModel?: string;
  /** E28: review each new video's script before its video is made. */
  reviewScript?: boolean;
  /** E23: the channel category and the default template (GET /api/templates); null clears. */
  category?: string | null;
  template?: string | null;
}
/** POST /api/profile: one section at a time. */
export type ProfileBody =
  | { section: "channel"; values: { channel: string; handle: string; niche: string; audience: string; description: string } }
  | { section: "posting"; values: { schedule: string[]; timezone: string } };
/** POST /api/secret?name= (this computer only) */
export interface SecretValue {
  name: SecretName;
  value: string;
}

// ---------- Login with an email code (E13) ----------
// Open without a session. When login is on, every other route answers 401 { error: "login required" } without one.

/** GET /api/auth/me: is login on, and who is signed in (no email = nobody). */
export interface AuthMe {
  enabled: boolean;
  email?: string;
  /** E14: the signed-in user's id, and whether they own this dashboard (app keys, the CLI's YouTube login). */
  userId?: string;
  owner?: boolean;
  /** E46 (#162): set while the new app is on: what the public sign-in screen needs. */
  newApp?: { price: string | null; google: boolean };
}

// ---------- Your own voice (E18) ----------
/** S18.7: a language the user can record their voice in (the provider's language code). */
export type CloneLanguageCode = "en-IN" | "hi-IN";
/** S18.7: a recording language and the paragraph to read in it (`htmlLang` for the page, `script` its writing system). */
export interface CloneLanguage {
  code: CloneLanguageCode;
  label: string;
  script: "Latin" | "Devanagari";
  htmlLang: string;
  paragraph: string;
  /** Issue #87: about how long reading it takes, in seconds. */
  seconds: number;
  /** Issue #87: short recording tips, in the language itself. */
  tips: string[];
}
/**
 * POST /api/voice/clone?provider=fish|sarvam&consent=1&lang=en-IN|hi-IN, body: the recording as audio/wav
 * (16-bit mono PCM, 20–120 s, at most 8 MB) → VoiceCloned. `lang` (S18.7) is the language the user read in: it goes to
 * the provider and is saved with the clone. Clones it privately at the provider with the user's key and
 * keeps only the provider's id; issue #87: one clone per language, so only the previous clone in that language is
 * deleted. The recording is never saved.
 * POST /api/voice/remove?provider=fish|sarvam[&lang=en-IN|hi-IN] → ApiMessage: deletes that language's clone (no lang:
 * every clone there) at the provider and in the settings (S18.6: once none is left, a Sarvam choice of "clone" goes
 * back to the default voice).
 * POST /api/voice/preview, body VoicePreviewBody → audio/wav (one short sentence in that voice, on the user's own key;
 * kept in memory for an hour). 400 for an unknown voice, a missing key or clone; 409 while another sample is made;
 * 502 with advice when the provider refuses. S18.6.
 */
export interface VoicePreviewBody {
  engine: "google" | "fish" | "sarvam";
  /** Google: a voice name. Sarvam: a built-in voice id or "clone". Fish: "clone". */
  voice: string;
  language: Language;
}
export interface VoiceCloned {
  message: string;
  /** When it was cloned (ISO). */
  at: string;
}

// ---------- Connections (E14) ----------
// GET /api/youtube/connect → 302 to Google; Google → GET /api/youtube/callback → 302 to /dashboard/profile?youtube=connected|<error>.
// POST /api/youtube/disconnect → ApiMessage.
/**
 * POST /api/account/delete → ApiMessage (S19.11 Delete Profile). Deletes the signed-in user's account and everything kept
 * for it, signs them out (the cookie is cleared). 403 for the owner; 409 while one of their videos is being made or waits.
 */
export interface AccountDeleteBody {
  /** Must be exactly "DELETE", typed by the user. */
  confirm: string;
}
/**
 * POST /api/connections/keys → ApiMessage (E16). A user's own keys, saved encrypted; null removes one. The client ID
 * and secret go together; a new or removed OAuth client disconnects YouTube. Not for the owner (their keys are .env).
 */
export interface KeysBody {
  values: Partial<Record<UserKeyName, string | null>>;
}
export interface GoogleApp {
  own: { oauth: boolean; apiKey: boolean };
  redirectUri: string;
  /** E19: the site has its own YouTube app, so Connect YouTube works without any keys. */
  shared: boolean;
  /** E19: the app this user's YouTube runs on: the site's, their own, or none yet. */
  using: "shared" | "own" | null;
}
/** POST /api/auth/request → 200 ApiMessage · 400 bad email · 429 too soon or too many · 502 the email failed. */
export interface AuthRequestBody {
  email: string;
}
/** POST /api/auth/verify → 200 AuthSignedIn + the session cookie (HttpOnly) · 400 · 401 wrong or expired code. */
export interface AuthVerifyBody {
  email: string;
  code: string;
}
export interface AuthSignedIn extends ApiMessage {
  email: string;
}
// POST /api/auth/logout → 200 ApiMessage; the cookie is cleared.

// ---------- E21 · the feature config (backend/config/features.yml) ----------

/** Every settings section with a visibility flag. A hidden one is not rendered and its routes answer 404. */
export type SectionId =
  | "youtubeStatusBadge" | "youtubeConnection" | "apiKeys" | "aiWriter" | "telegramBot" | "channelProfile" | "posting"
  | "videoSettings" | "audioSettings" | "cloneVoice" | "voiceSamples" | "runMode" | "ideas" | "setupPage"
  | "editingStyle" | "recordingStudio" | "downloadPack" | "linkedin" | "voicePicker" | "instagramConnection" | "unifiedApp";
/** voice = Audio settings' providers; writer = "Which AI writes your videos"; video = the model that builds the scenes. */
export type FeatureBlockId = "voice" | "writer" | "video";
export interface PublicModel {
  id: string;
  label: string;
  default: boolean;
  /** e.g. "Most affordable". */
  tag?: string;
}
export interface PublicProvider {
  id: string;
  label: string;
  default: boolean;
  /** Only the enabled models. */
  models: PublicModel[];
}
export interface PublicBlock {
  /** Only the enabled providers. */
  providers: PublicProvider[];
}
/**
 * GET /api/config/public → 200 PublicFeatures. What the settings pages may offer: never env var names, prices,
 * disabled options or how keys are handled.
 */
export interface PublicFeatures {
  sections: Record<SectionId, boolean>;
  voice: PublicBlock;
  writer: PublicBlock;
  video: PublicBlock;
  /** Where Clone my voice may record to. */
  cloneProviders: ("fish" | "sarvam")[];
}

// ---------- E24: the daily video quota (issue #25) ----------

/** A user's quota today. The day ends at midnight in the quota's timezone (Asia/Kolkata). */
export interface DailyQuota {
  /** New videos started today that count (failed or cancelled ones are refunded). */
  used: number;
  /** null: no limit (the owner, or a user marked unlimited). */
  limit: number | null;
  remaining: number | null;
  /** ISO time of the next reset (midnight IST). */
  resetsAt: string;
  unlimited: boolean;
}

/** 429 from POST /api/generate (and any route that starts a new video) when the quota is used up. */
export interface QuotaExceeded {
  error: string;
  code: "DAILY_QUOTA_EXCEEDED";
  limit: number;
  used: number;
  resetsAt: string;
}

/** GET /api/admin/users (the owner only; 403 for anyone else). */
export interface AdminUsers {
  /** The global default (null: none), and the day's timezone. */
  defaultDaily: number | null;
  timezone: string;
  users: AdminUser[];
  /** E37: every voice and writer model in the feature config, on or off, for the override pickers. */
  options: { audio: AdminModelOption[]; llm: AdminModelOption[]; video: AdminModelOption[] };
  /** The latest changes, newest first (at most 50). */
  audit: { at: string; by: string; user: string; field: string; from: string; to: string }[];
}
export interface AdminUser {
  userId: string;
  email: string | null;
  owner: boolean;
  used: number;
  /** What applies now (null: unlimited). */
  limit: number | null;
  /** Their own limit; null = the default. */
  daily: number | null;
  unlimited: boolean;
  /** E37: the voice and AI model this user's new videos use, and where each comes from. */
  audio: AdminEffectiveModel;
  llm: AdminEffectiveModel;
  video: AdminEffectiveModel;
}

// ---------- E37: per-user model overrides (issue #84) ----------

/** admin: the owner's override; user: the user's own choice; default: the feature config's default. */
export type ModelSource = "admin" | "user" | "default";
export interface AdminEffectiveModel {
  provider: string;
  model: string;
  /** "Fish Audio S3 Pro (free)". */
  label: string;
  source: ModelSource;
  /** The override names a model no longer in the feature config: the user's choice or the default applies. */
  invalid?: boolean;
}
export interface AdminModelOption {
  provider: string;
  providerLabel: string;
  model: string;
  label: string;
  /** false: turned off for everyone (the owner may still assign it to one user). */
  enabled: boolean;
  tag?: string;
  /** A price hint, when the feature config gives one. */
  price?: string;
}
/**
 * POST /api/admin/overrides → 200 ApiMessage: set (provider + model, which must be in the feature config) or clear
 * (null) one user's audio and/or LLM override. Applies to their new videos only.
 */
export interface AdminOverrideBody {
  userId: string;
  audio?: { provider: string; model: string } | null;
  llm?: { provider: string; model: string } | null;
  video?: { provider: string; model: string } | null;
}
/** POST /api/admin/quota → 200 ApiMessage: change one user's limit (daily: null = the default), unlimited, or reset today. */
export interface AdminQuotaBody {
  userId: string;
  daily?: number | null;
  unlimited?: boolean;
  reset?: true;
}
/** POST /api/admin/quota/default → 200 ApiMessage: the global default (null: no limit). */
export interface AdminDefaultBody {
  defaultDaily: number | null;
}

// ---------- E25: one workflow per video (issue #21) ----------

/** One video a user started, with its own progress (its own run file). */
export interface VideoRow {
  /** The run id: its workflow is /dashboard/runs?run=<runId>. "" for a video still waiting in line. */
  runId: string;
  episode: string | null;
  title: string;
  layout: VideoLayoutId;
  /** ISO time it started. */
  startedAt: string;
  /** E28: "review" = waiting for the creator's script review. */
  state: "queued" | "making" | "review" | "completed" | "failed";
  /** "Writing the script…", "Failed at fact-checking", "Queued (#2)"; null when completed. */
  stage: string | null;
  step: string | null;
  /** 0–100: the making steps done. */
  progress: number;
  /** Completed: where its draft is now. */
  draft: DraftStatus | null;
  costUsd: number;
  place?: number;
  error?: string;
  /** E23: the template it was made with (its name), null for a video from before templates. */
  template?: string | null;
  /** E28: the Monetization Safety verdict, null before the check ran. */
  safety?: SafetyVerdict | null;
  /** E32: "recording" for a Recording Studio video (animated over the creator's own voice). */
  source?: "recording";
  /** E33 (issue #45): how many times it was retried; its cost includes every attempt. */
  retries?: number;
  /** E33: a failed video: why (plain words), whether a retry may help, and the done steps it may be redone from. */
  retry?: { reason: string; kind: "retryable" | "permanent"; retries: number; maxRetries: number; redo: string[] };
  /** E34 (issue #46): downloaded at least once. */
  downloaded?: boolean;
}
/** E32 (issue #16): GET /api/recording/limits → what Recording Studio takes. */
export interface RecordingLimits {
  maxMb: number;
  maxMinutes: number;
  /** The Content-Types the upload takes. */
  types: string[];
  /** False when the transcription key (OpenAI) is missing: the page says so before an upload. */
  ready: boolean;
}
/** E32: POST /api/recording/upload?lang=en|hi|auto&name=&layout=&style= with the raw file as the body → 202 ApiMessage (+ queued). */
export type RecordingLanguage = "en" | "hi" | "auto";

/** GET /api/videos → every video started in the last 30 days, newest first, with the filter counts. */
export interface VideoList {
  videos: VideoRow[];
  counts: { all: number; making: number; completed: number; failed: number };
}
/**
 * E33 (issue #45): restarting a failed video.
 * GET /api/retry/plan?run=<runId>&mode=resume|from|restart[&step=<step>] → RetryPreview: what is reused and what runs again
 * (done steps' files checked), with an estimate. POST /api/retry with the same query → 202 ApiMessage: resume (default)
 * goes on from the failed step reusing every finished one; from = redo from a finished step; restart = start over.
 * 409 "Already running" while this user's job runs · 429 after RetryPreview.maxRetries retries. Never counts as a new video.
 */
export type RetryMode = "resume" | "from" | "restart";
export interface RetryPreview {
  mode: RetryMode;
  /** The step it starts at, and its name ("Video"); null when nothing is left to make. */
  from: string | null;
  fromLabel: string | null;
  /** Finished steps kept ("Reused ✓"), by name. */
  reused: string[];
  /** Steps that run (again), by name. */
  rerun: string[];
  /** Finished steps whose saved files were missing or changed (they run again), by name. */
  missing: string[];
  /** A video from before checkpoints: its finished steps are reused as they are (no files to check). */
  legacy: boolean;
  retries: number;
  maxRetries: number;
  /** What the steps that run again cost last time (else typical), in USD, and how long (ms). */
  estimateUsd: number;
  estimateMs: number;
}


// ---------- E23: video templates by channel category ----------

/** A channel category (YouTube niche) in the Video templates dropdown. */
export interface TemplateCategory {
  id: string;
  icon: string;
  label: string;
  /** The Hindi label. */
  hi: string;
  description: string;
  /** Templates made for it (the universal ones not counted). */
  own: number;
}
/** A video template: a config bundle the pipeline reads (never a video file). */
export interface VideoTemplate {
  id: string;
  version: number;
  name: string;
  description: string;
  universal: boolean;
  categories: string[];
  /** false: coming soon (the engine can't make its visual style yet); can't be picked. */
  renders: boolean;
  tags: string[];
  badges: ("popular" | "new")[];
  layouts: VideoLayoutId[];
  languages: Language[];
  /** The scene style its preview shows: box-world, neon, chapters (or rotate, whiteboard, … for coming soon). */
  style: string;
  /** What it controls, one line each ("Tone: dramatic", "Music: tense"), for the detail view. */
  controls: string[];
}
/** GET /api/templates */
export interface TemplatesList {
  categories: TemplateCategory[];
  templates: VideoTemplate[];
  /** The template a user without a choice gets. */
  defaultTemplate: string;
  /** The user's saved choice. */
  selected: { category: string | null; template: string | null };
}

// ---------- E34: the manual-upload download pack (issue #46) ----------

export type UploadPlatform = "youtube" | "instagram";
export type MetaField = "title" | "description" | "tags" | "caption" | "hashtags";
/** The text to paste on each platform. */
export interface PlatformMetadata {
  youtube: { title: string; description: string; tags: string[] };
  instagram: { caption: string; hashtags: string[] };
}
/**
 * GET /api/download/info?run=<runId> → DownloadInfo (a finished video of this user's; 404 otherwise). The text comes from
 * the video's own metadata, else it is written once with the cheap default AI and saved.
 */
export interface DownloadInfo {
  runId: string;
  episode: string;
  title: string;
  layout: VideoLayoutId;
  /** The names the files download as ("why-dns-breaks_9x16.mp4"). */
  fileName: string;
  coverFileName: string | null;
  zipFileName: string;
  seconds: number | null;
  width: number;
  height: number;
  /** The MP4's size in bytes; null when it can't be read now. */
  sizeBytes: number | null;
  metadata: PlatformMetadata;
  /** draft: from the video's own title and tags; ai: written for the pack; edited: changed by the creator. */
  source: "draft" | "ai" | "edited";
  limits: { youtube: { title: number; descriptionBytes: number; tagsChars: number }; instagram: { caption: number; hashtags: number } };
  /** Tick YouTube's "altered or synthetic content" (the Monetization Safety decision), and why. */
  disclosure: { required: boolean; reasons: string[] };
  /** When it was first downloaded; null when never. */
  downloaded: string | null;
  /** Show "Connect YouTube to publish in one click" (not connected, and the YouTube card is on). */
  connectPrompt: boolean;
}
/** POST /api/download/meta?run=<runId> with a partial PlatformMetadata → 200 { message, metadata } · 400 over a limit. */
export interface DownloadMetaResult extends ApiMessage {
  metadata: PlatformMetadata;
}
/** POST /api/download/regenerate?run=<runId>&field=<MetaField> → 200 DownloadMetaResult (one field written again; its cost on the video). */
/**
 * POST /api/download/link?run=<runId>&kind=video|cover|zip&platform=youtube|instagram → 200 DownloadLink: a link that works
 * for 10 minutes, only for the signed-in user who asked (GET /api/download/file?t=…, streamed, Range for the video).
 * 429 past the per-user limit.
 */
export interface DownloadLink {
  url: string;
  expiresAt: string;
  fileName: string;
}
/** POST /api/download/copied?run=<runId>&field=<MetaField>&platform=… → 204 (the MetadataCopied event). */

// ---------- E36 · LinkedIn posts (issues #50, #53–#64) ----------

/** The post types a LinkedIn post can be. Keep in step with LI_POST_TYPES in lib/linkedin.ts. */
export type LiPostType = "text" | "image" | "image-only" | "carousel" | "multi-image" | "poll";
export type LiLanguage = "en" | "hi" | "hinglish";
/** What the AI read from the profile PDF (or the user typed); every field editable on the review page. */
export interface LiCaptured {
  name: string;
  headline: string;
  role: string;
  company: string;
  /** Years of experience, null when unknown. */
  years: number | null;
  location: string;
  industry: string;
  /** Career highlights the posts draw stories from. */
  highlights: string[];
  /** A short summary of the About section, in the user's words. */
  about: string;
}
export interface LiPillar {
  title: string;
  note: string;
}
export interface LiVoice {
  language: LiLanguage;
  tone: string;
  audience: string;
  /** "Never post about". */
  avoid: string;
}
export interface LiRhythm {
  /** Posting days, 0 = Monday … 6 = Sunday. */
  days: number[];
  /** "HH:MM" (the user's time zone) the day before a posting day, when the draft should be ready. */
  draftBy: string;
  /** "HH:MM" to ask for today's thought, or null for never. */
  askAt: string | null;
  /** Not approved yet: remind again in the evening (6 PM), the next morning, or never. */
  remind: "evening" | "morning" | "never";
  notify: { email: boolean; telegram: boolean };
}
/** GET /api/linkedin/profile → the user's LinkedIn profile (one per user, MongoDB `linkedin_profiles`). */
export interface LinkedInProfile {
  /** Where the profile came from; null before setup step 1. */
  source: "pdf" | "linkedin" | "typed" | null;
  /** The setup step the user is on; "done" once the first week is planned. */
  step: "profile" | "review" | "types" | "done";
  captured: LiCaptured;
  expertise: string[];
  pillars: LiPillar[];
  voice: LiVoice;
  postTypes: LiPostType[];
  rhythm: LiRhythm;
  updatedAt: string;
}
/** POST /api/linkedin/profile/typed: a few lines about the user's work instead of the PDF. */
export interface LiTypedInput {
  text: string;
}
/** E36: where a post is: an idea → (drafting) → a draft waiting for review → approved → on LinkedIn. E44 (issue
 * #147): "drafting" while the AI writes it or draws its picture, "failed" when that stopped (the reason in `error`). */
export type LiPostStatus = "idea" | "drafting" | "review" | "approved" | "posted" | "failed";
/** E44 (issue #148): one change of a post's status. */
export interface LiStatusChange {
  status: LiPostStatus;
  at: string;
}
/** E44 (issue #148): one AI step that cost money: the text (a draft or a rewrite) or the picture. */
export interface LiCost {
  step: "text" | "image";
  /** "Draft", "Rewrite with your thoughts", "Picture". */
  what: string;
  usd: number;
  /** The model that did it, when known. */
  model?: string;
  at: string;
}
/** One version of a post's text (S36.8: v1 by the AI, then the user's thoughts or their own edit). */
export interface LiVersion {
  n: number;
  by: "ai" | "thoughts" | "edit";
  text: string;
  /** What changed: the user's thoughts for a refine, "" otherwise. */
  note: string;
  at: string;
  /** Image + text / multi-image: what the picture should show. */
  imageBrief?: string;
  /** PDF carousel: one line per slide. */
  slides?: string[];
  poll?: { question: string; options: string[] };
  /** S36.11: the picture's file name (GET /api/linkedin/posts/image?id=&n=), for Image + text posts. */
  image?: string;
  /** Who made the picture: the AI from the brief, or the user's own photo. */
  imageBy?: "ai" | "upload";
  /** Why the AI couldn't draw it this time (the post is kept without a picture). */
  imageError?: string;
}
/** A LinkedIn post (MongoDB `linkedin_posts`), from an idea on the calendar to the post on LinkedIn. */
export interface LinkedInPost {
  id: string;
  /** "YYYY-MM-DD": the day it goes out. */
  day: string;
  /** "auto" = the AI picks from the user's post types when it drafts. */
  type: LiPostType | "auto";
  about: string;
  thoughts: string;
  status: LiPostStatus;
  /** calendar = the user's idea; pillar = the AI picked a topic from a content pillar (S36.6). */
  source: "calendar" | "pillar";
  versions: LiVersion[];
  /** Index into versions of the text shown and approved. */
  current: number;
  approvedAt: string | null;
  postedAt: string | null;
  /** S36.10: the post's link on LinkedIn once the user marks it posted. */
  link: string | null;
  emailedAt: string | null;
  remindedAt: string | null;
  costUsd: number;
  /** E44: each AI step's cost (posts from before E44 have only `costUsd`). */
  costs?: LiCost[];
  /** E44: every status the post has had, oldest first (posts from before E44 start when they were first saved after it). */
  history?: LiStatusChange[];
  /** E44: why drafting failed (status "failed"), short and safe to show. */
  error?: string | null;
  createdAt: string;
  updatedAt: string;
}
/** GET /api/linkedin/posts?from=&to= */
export interface LinkedInPosts {
  posts: LinkedInPost[];
}
/** E44 (issues #146, #149): GET /api/linkedin/posts/list?page=&status= → one page of the user's posts as cards,
 * newest day first, LI_PAGE_SIZE a page; `page` is clamped to 1…pages. GET /api/linkedin/posts/one?id= → one post. */
export interface LiPostPage {
  posts: LinkedInPost[];
  page: number;
  pages: number;
  size: number;
  /** Posts matching the filter. */
  total: number;
  /** Every post of the user by status, and "all"; for the filter chips. */
  counts: Record<LiPostStatus | "all", number>;
}
/** S36.8, each answers the post: POST /api/linkedin/posts/text (the user's edit, a new version), /posts/refine
 * (the AI rewrites with the user's thoughts), /posts/restore (make version n current), /posts/approve. Any change
 * to an approved post's text or type sends it back to review. */
export interface LiTextEdit {
  id: string;
  text: string;
  imageBrief?: string;
  slides?: string[];
  poll?: { question: string; options: string[] };
}
export interface LiRefine {
  id: string;
  thoughts: string;
}
/** S36.10: POST /api/linkedin/posts/posted → the post, On LinkedIn (an approved post and its linkedin.com link). */
export interface LiPosted {
  id: string;
  link: string;
}
/** S36.11: POST /api/linkedin/posts/image {id} → the post with a new AI picture for its current version (503 without
 * an image key). POST /api/linkedin/posts/photo?id= with the raw PNG/JPEG/WebP (≤ 8 MB) → the post with the user's
 * own photo. Either sends an approved post back to review. GET /api/linkedin/posts/image?id=&n= → the picture. */
export interface LiImageAsk {
  id: string;
}
export interface LiRestore {
  id: string;
  n: number;
}
/** POST /api/linkedin/posts (a new idea) and /api/linkedin/posts/edit (id + the fields that change). */
export interface LiIdeaInput {
  day: string;
  type: LiPostType | "auto";
  about: string;
  thoughts?: string;
}

// ---- E45 S45.3 (#157): the new app's idea sets and posts (only while sections.unifiedApp is on) ----

export type IdeaMode = "week" | "video" | "one" | "write";
export type IdeaStage = "plan" | "story" | "drafts";
export type PostKind = "video" | "text" | "image" | "carousel" | "pdf" | "short";
export type PostPlatform = "youtube" | "instagram" | "linkedin" | "x";
export type PostStatus = "draft" | "scheduled" | "posted" | "failed";
/** Only a draft has a detail; other statuses have null. */
export type DraftDetail = "check" | "approved" | "story" | "making" | "stopped";

export interface IdeaSet {
  id: string;
  idea: string;
  sources: PostSource[];
  mode: IdeaMode;
  kinds: PostKind[];
  points: PlanPoint[];
  /** E47 (#172): the job working on this set, and E48: one teaching angle per kind. */
  job?: SetJob;
  /** E48 (#178): the video's story and the job writing it. */
  story?: Story;
  storyJob?: SetJob;
  /** E49: the job writing the drafts. */
  draftsJob?: SetJob;
  /** E48 (#179): when the user said yes to the video. */
  videoAsked?: string;
  /** E50 (#188): the theme of that video. */
  videoTheme?: string;
  videoCaptions?: string;
  /** E50 (#190): seconds; 60 when unset. */
  videoLength?: 30 | 45 | 60 | 90 | 120;
  videoShape?: string;
  /** E50 S50.4 (#190): the video template picked for this video; none = the user's usual one. */
  videoTemplate?: string;
  videoStyle?: string;
  angles?: Partial<Record<PostKind, string>>;
  stage: IdeaStage;
  language: string;
  /** E47: the day (and time) picked in the calendar, kept for the Time step. */
  day: string | null;
  time: string | null;
  /** E47: where a "one post" set goes. */
  platforms: PostPlatform[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** One record per platform, written only by the server: nothing is posted twice. */
export interface Delivery {
  platform: PostPlatform;
  state: "waiting" | "sending" | "posted" | "failed";
  url?: string;
  reason?: string;
  /** E54: when the send was claimed. */
  at?: string;
  /** E54 S54.6: how many short problems it met, and when it goes again. */
  tries?: number;
  retryAt?: string;
  /** E54 S54.6: the one thing the user can do about a failure. */
  action?: "connect" | "edit" | "retry" | "check";
  /** E54 S54.7: the failure was emailed. */
  told?: boolean;
  /** E57: the platform's own id for the post. */
  ref?: string;
  /** E55 S55.3: the platform's numbers, once we have them (E57 collects them). */
  views?: number;
  likes?: number;
  comments?: number;
}

/** The words as they were before a change. */
export interface PostSnapshot {
  at: string;
  title: string;
  text: Partial<Record<PostPlatform, string>>;
  platforms: PostPlatform[];
}

export interface AppPost {
  id: string;
  setId: string | null;
  kind: PostKind;
  platforms: PostPlatform[];
  title: string;
  titleOptions: string[];
  text: Partial<Record<PostPlatform, string>>;
  media: string[];
  aiLabel: boolean;
  day: string | null;
  times: Partial<Record<PostPlatform, string>>;
  /** E53: the time zone `day` and `times` are in. */
  zone?: string;
  /** E53 (#212): a video still being made keeps this time; approving it schedules it. */
  held?: boolean;
  /** E52 (#209): the platforms the user posts to by hand (not open to us yet), and when we emailed the reminder. */
  byHand?: PostPlatform[];
  remindedAt?: string | null;
  status: PostStatus;
  detail: DraftDetail | null;
  /** E54 S54.7: which emails about this post went out. */
  told?: ("ready" | "posted")[];
  deliveries: Delivery[];
  history: PostSnapshot[];
  chat: { role: "user" | "ai"; text: string; at: string }[];
  /** E49 (#184): a carousel's or PDF's pages after the title page: 3 steps and the last page. */
  pages?: { title: string; body: string }[];
  /** E49 (#183): which card design, and the user's own photo behind it. */
  look?: number;
  photo?: string | null;
  /** E49: what the AI calls for this draft cost. */
  costUsd?: number;
  /** The pipeline run that makes this post's video. */
  runId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

// ---- E53 S53.1 (#211): POST /api/app/plan?tz= {way, ids, from?} → the times (nothing is saved) ----

/** daily: one a day on the posting plan; day: all on one day; now. */
export type TimeWay = "daily" | "day" | "now";
export interface PlannedTime {
  id: string;
  day: string;
  times: Partial<Record<PostPlatform, string>>;
}
export interface TimePlan {
  zone: string;
  items: PlannedTime[];
}
/** POST /api/app/schedule?tz= {items: [{id, version, day, times}]} → the posts. An approved draft becomes scheduled;
 * a video still being made keeps the time. */
/** POST /api/app/close?tz= {items} → pairs of posts for one platform less than 3 hours apart. A note, never a stop. */
export interface CloseTimes {
  items: { platform: PostPlatform; first: string; second: string }[];
}
export interface ScheduleAnswer {
  items: AppPost[];
}

// ---- E45 S45.5 (#159): the new app's user settings ----

export interface AppSettings {
  topics: string[];
  audience: string;
  postLanguage: string;
  tone: string[];
  appLanguage: string;
  name: string;
  /** "auto" = the device's time zone. */
  timeZone: string;
  clock: "12" | "24";
  usualTimes: string[];
  plan: { days: ("Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun")[]; time: string };
  video: { seconds: number; aspect: "9:16" | "16:9"; editStyle: string; captions: string; theme: string; platforms: PostPlatform[] };
  alerts: { ready: boolean; posted: boolean; weekly: boolean; reminders: boolean };
  /** E46 (#164): the two questions were answered or skipped. */
  welcomed: boolean;
}

export interface AppSettingsView {
  settings: AppSettings;
  /** The post languages, A to Z. */
  languages: { code: string; name: string }[];
}

// ---- E55 S55.1 (#225): the Posts list (GET /api/app/posts/list?tab=&q=&page=) ----
export type PostsTab = "all" | "draft" | "scheduled" | "posted" | "failed";
export interface PostList {
  /** One page, 8 at most, in order. */
  items: AppPost[];
  /** For the ideas with two or more posts in this list. */
  ideas: Record<string, { title: string; count: number; drafts: boolean }>;
  total: number;
  page: number;
  pages: number;
  /** False: this user has no posts at all. */
  any: boolean;
}

// ---- E45 S45.6 (#160): what each platform accepts (GET /api/app/rules) ----

export interface KindRule {
  platforms: PostPlatform[];
  /** Ticked on a new post. */
  ticked: PostPlatform[];
  /** The note shown where a platform gets a converted version. */
  notes: Partial<Record<PostPlatform, string>>;
}

export interface PlatformRules {
  checked: string;
  kinds: Record<PostKind, KindRule>;
  xLimit: number;
}

/** E47 (#168): one thing to make posts from. Only its text and link are kept. */
export interface PostSource {
  kind: "youtube" | "article" | "file" | "photo";
  name: string;
  url?: string;
  text: string;
}

/** E47 (#171): this month's use. `renews` is the day the count starts again. */
export interface AppUsage {
  /** E59: the plan, when the site has one set (env APP_PLAN); never a made-up one. */
  plan?: { name: string; price: string; renews: string };
  videos: { used: number; limit: number };
  posts: { used: number; limit: number };
  renews: string;
}

/** E47 (#172): `step` is the line being worked on; `of` what it was made from; `server` who runs it. */
export interface SetJob {
  status: "working" | "done" | "failed";
  step: number;
  of: string;
  server: string;
  error?: string;
}

/** E48 (#175): a main point, the pages behind it, and whether it is the user's own words. */
export interface PlanPoint {
  text: string;
  links: string[];
  own: boolean;
}

/** E48 (#178): 12 lines, a picture idea for each, what to read carefully, and the pages the facts were checked on. */
export interface Story {
  lines: { text: string; picture: string }[];
  cautions: string[];
  sources: string[];
}

/** E50 (#187): GET /api/app/video?set= — where the story's video is. */
/** E25 S25.4: a video that finished or stopped, for the new app's notice. */
export interface VideoNotice {
  /** The video draft's id. */
  id: string;
  setId: string;
  title: string;
  ready: boolean;
}

export interface VideoNow {
  state: "queued" | "making" | "ready" | "stopped";
  /** 0–100. */
  progress: number;
  /** "Writing the script…" while making. */
  stage: string | null;
  place?: number;
  /** About how long is left, from past videos; missing when there are none to go by. */
  minutes?: number;
  /** Ready: the MP4's path for /media. */
  mp4?: string;
  /** Stopped: the part that failed, in everyday words. */
  part?: string;
}

/** E52 (#203): GET /api/app/accounts — the four places a post can go. No token is ever in it. */
export interface AppAccount {
  platform: PostPlatform;
  /** again: the access ran out; personal: Instagram's personal account; soon: not open yet. */
  state: "connected" | "again" | "off" | "soon" | "personal" | "unchecked";
  /** The account's name when connected. */
  account: string | null;
  /** Why it isn't ready, in one line. */
  note: string | null;
  /** #208: scheduled posts that would move to Drafts on Disconnect. */
  waiting: number;
}

/** E58 S58.3: something the user added about themselves. */
export interface BrandItem {
  id: string;
  kind: "pdf" | "website" | "logo" | "photo";
  name: string;
  /** The kept picture (logo and photos only). */
  file?: string;
}
export interface BrandSuggestion {
  topics: string[];
  audience: string;
  items: BrandItem[];
}

/** E58 S58.6: a model to pick ("provider/model") and how it reads. */
export interface AppModel {
  id: string;
  label: string;
}
export type ModelQuick = "fast" | "balanced" | "best";
export interface AppModels {
  writers: AppModel[];
  voices: AppModel[];
  picked: { writer: string; voice: string };
  quick: Record<ModelQuick, { writer: string; voice: string }>;
  /** null: your own mix. */
  mix: ModelQuick | null;
  warning: string | null;
}

/** E60: the owner's page. Never part of a customer's answer. */
export interface OwnerAi {
  quick: { name: ModelQuick; writer: string; voice: string; image: string; video: string; postUsd: number; videoUsd: number; month: number }[];
  monthUsd: number;
  todayUsd: number;
  models: (AppModel & { on: boolean })[];
  changes: { id: string; on: boolean; by: string; at: string }[];
  /** E61: "all" or platform names whose posting is stopped. */
  stopped: string[];
}
