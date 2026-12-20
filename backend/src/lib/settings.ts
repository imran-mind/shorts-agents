// The owner's profile settings (video language and length) and the values each run was made with.
import { isCategory, snapshotOf, styleOf, templateProblem } from "./templates.ts";
import { FACELESS, MAX_IMAGES, VISUAL_STYLE_IDS, type VisualStyle } from "./looks.ts";
import { z } from "zod";
import { DEFAULT_GEMINI_MODEL, DEFAULT_OPENAI_MODEL, PROVIDERS, type Config } from "./schemas.ts";
import { allowed, blockOf, features, type Features } from "./features.ts";
import { FISH_MODEL_IDS, isSarvamVoice, VOICE_ENGINE_IDS, type VoiceEngineId } from "./voices.ts";
import { scriptShape, type ScriptShape } from "./scriptCheck.ts";
import { CAPTION_STYLE_IDS, CAPTION_STYLES, EDIT_STYLE_IDS, EDIT_STYLES, isEditStyleId, type CaptionStyleId, type EditStyleId } from "./editing.ts";
import { isLayoutId, LAYOUT_IDS, LAYOUTS, type LayoutId } from "./layouts.ts";

export type Language = Config["language"];
export const LANGUAGES = ["english", "hinglish"] as const satisfies readonly Language[];
/** The video lengths the dashboard offers, in seconds. */
export const LENGTH_PRESETS = [10, 15, 20, 30, 45, 55, 60, 75, 90, 120, 150, 170] as const;

/** The voices the profile page offers (Google Chirp3-HD male voices, picked from Google's en-IN / hi-IN lists). */
export const VOICES = {
  english: ["en-IN-Chirp3-HD-Fenrir", "en-IN-Chirp3-HD-Charon", "en-IN-Chirp3-HD-Orus", "en-IN-Chirp3-HD-Puck", "en-IN-Chirp3-HD-Iapetus"],
  hinglish: ["hi-IN-Chirp3-HD-Fenrir", "hi-IN-Chirp3-HD-Orus", "hi-IN-Chirp3-HD-Charon", "hi-IN-Chirp3-HD-Puck"],
} as const satisfies Record<Language, readonly string[]>;

/** Voice engines (video.engine), with the dashboard's labels. E18: Fish Audio speaks with the user's cloned voice; Sarvam with its own voices or the clone (S18.6). */
export const VOICE_ENGINES = [
  { id: "google", label: "Google Text-to-Speech (Chirp3-HD)" },
  { id: "kokoro", label: "Kokoro (local, free)" },
  { id: "fish", label: "Fish Audio · your own cloned voice" },
  { id: "sarvam", label: "Sarvam · Indian voices, or your own cloned voice" },
] as const satisfies readonly { id: VoiceEngineId; label: string }[];
/** Video engines (video.renderer). */
export const RENDERERS = [{ id: "remotion", label: "Remotion · animated scenes" }] as const;

/** E31: the editing and caption styles the dashboard offers (Video settings), from lib/editing.ts. */
export const editStyleOptions = () => EDIT_STYLE_IDS.map((id) => ({ id, label: EDIT_STYLES[id].label, blurb: EDIT_STYLES[id].blurb }));
export const captionStyleOptions = () => CAPTION_STYLE_IDS.map((id) => ({ id, label: CAPTION_STYLES[id].label }));

/**
 * E31: the editing and caption style a run renders with: pinned on the run when its video was first made (so edits
 * and re-renders keep the look), else the user's settings. `engineOn` false (the editingStyle flag off) = classic.
 */
export function runEditing(run: RunLike, cfg: Pick<Config, "video">, engineOn: boolean): { editing: EditStyleId; captions: CaptionStyleId | null } {
  if (!engineOn) return { editing: "classic", captions: null };
  const pinned = run.editing as { editing?: unknown; captions?: unknown } | undefined;
  if (pinned && isEditStyleId(pinned.editing)) return { editing: pinned.editing, captions: (CAPTION_STYLE_IDS as readonly unknown[]).includes(pinned.captions) ? (pinned.captions as CaptionStyleId) : null };
  return { editing: cfg.video.editStyle, captions: cfg.video.captionStyle };
}

/** E22: the layouts the dashboard offers (settings cards, per-video toggle), from lib/layouts.ts. */
export const layoutOptions = () =>
  LAYOUT_IDS.map((id) => {
    const l = LAYOUTS[id];
    return { id, label: l.label, ratio: l.ratio, width: l.width, height: l.height, frame: l.frame, platforms: l.platforms };
  });

/**
 * E22: the layout a run makes its video in: the one chosen for it when it was started (`run.layout`), else the
 * user's default. The video step pins it on the run, so later edits and re-renders keep it.
 */
export function runLayout(run: RunLike, cfg: Pick<Config, "video">): LayoutId {
  return isLayoutId(run.layout) ? run.layout : cfg.video.layout;
}

const oneOf = (list: readonly string[]) => z.string().refine((v) => list.includes(v), { message: `pick one of ${list.join(", ")}` });

/** What the dashboard may change (all optional; at least one). */
export const settingsInputSchema = z
  .strictObject({
    language: z.enum(LANGUAGES).optional(),
    targetSeconds: z
      .int()
      .refine((s) => (LENGTH_PRESETS as readonly number[]).includes(s), { message: `pick one of ${LENGTH_PRESETS.join(", ")} seconds` })
      .optional(),
    voice: oneOf(VOICES.english).optional(),
    hinglishVoice: oneOf(VOICES.hinglish).optional(),
    engine: z.enum(VOICE_ENGINE_IDS).optional(),
    fishModel: z.enum(FISH_MODEL_IDS).optional(),
    sarvamVoice: z.string().refine((v) => isSarvamVoice("english", v), "pick a Sarvam English voice or your cloned voice").optional(),
    sarvamHinglishVoice: z.string().refine((v) => isSarvamVoice("hinglish", v), "pick a Sarvam Hindi voice or your cloned voice").optional(),
    renderer: z.enum(["remotion"]).optional(),
    layout: z.enum(LAYOUT_IDS).optional(),
    // E31: the editing style and caption style of new videos (null = the editing style's own captions).
    editStyle: z.enum(EDIT_STYLE_IDS).optional(),
    captionStyle: z.enum(CAPTION_STYLE_IDS).nullable().optional(),
    // E42: the look of the AI Faceless Story's pictures.
    visualStyle: z.enum(VISUAL_STYLE_IDS).optional(),
    // E16: which AI writes, and its model. Claude: Claude Code's short names; OpenAI: any model name.
    provider: z.enum(PROVIDERS).optional(),
    claudeModel: z.enum(["sonnet", "opus", "haiku"]).optional(),
    openaiModel: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,60}$/, "a model name like gpt-6-luna").optional(),
    // E21: Gemini, and the model that builds the video (Claude).
    geminiModel: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,60}$/, "a model name like gemini-3.5-flash-lite").optional(),
    videoModel: z.enum(["sonnet", "opus", "haiku"]).optional(),
    // E28: review each new video's script before its video is made.
    reviewScript: z.boolean().optional(),
    // E23: the channel category and the default video template (config/templates.yml); null clears.
    category: z.string().refine((v) => isCategory(v), "pick a category from the list").nullable().optional(),
    template: z.string().refine((v) => templateProblem(v) === null, "pick a template from the list (coming-soon ones can't be picked yet)").nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "nothing to change" });
export type SettingsInput = z.infer<typeof settingsInputSchema>;

const pinnedSchema = z.object({ language: z.enum(LANGUAGES), targetSeconds: z.int().min(10).max(170), wordsPerSecond: z.number().positive().optional() });
export type RunSettings = z.infer<typeof pinnedSchema>;

/** Scripts written before these settings existed: English, 12–16 lines, 170–210 words. */
export const LEGACY_SHAPE: ScriptShape = { minWords: 170, maxWords: 210, minLines: 12, maxLines: 16, twistLine: 9 };

type RunLike = Record<string, unknown>;

/** S42.5: the free Kokoro voice reads Hinglish slower than the provider voices (measured 2.6 and 2.7 words a second; config has 3.2). */
export const KOKORO_HINGLISH_PACE = 2.65;

/** The script step pins today's settings on the run, so later steps and edits use the same ones. */
export function pinSettings(run: RunLike, cfg: Pick<Config, "language" | "script">, kokoro = false): RunSettings {
  const pace = kokoro && cfg.language === "hinglish" && cfg.script.wordsPerSecond.hinglish > KOKORO_HINGLISH_PACE ? { wordsPerSecond: KOKORO_HINGLISH_PACE } : {};
  const settings = { language: cfg.language, targetSeconds: cfg.script.targetSeconds, ...pace };
  run.settings = settings;
  return settings;
}

/** E42: the look a run's pictures are drawn in: pinned by the style step. */
export const visualStyleOf = (run: RunLike): VisualStyle => VISUAL_STYLE_IDS.find((s) => s === run.visualStyle) ?? "dark_tech";

/** E42: one picture per line, so an AI faceless story long enough for 12 lines has at least 12. */
const shapeFor = (run: RunLike, shape: ScriptShape): ScriptShape =>
  styleOf(snapshotOf(run)) === FACELESS ? { ...shape, minLines: Math.max(shape.minLines, Math.min(MAX_IMAGES, shape.maxLines)) } : shape;

/** The language and script shape a run was made with: pinned, legacy (an older script), or today's config. */
export function settingsOf(run: RunLike, cfg: Pick<Config, "language" | "script">): { language: Language; shape: ScriptShape; legacy: boolean } {
  const pinned = pinnedSchema.safeParse(run.settings);
  if (pinned.success) return { language: pinned.data.language, shape: shapeFor(run, scriptShape(pinned.data.targetSeconds, pinned.data.wordsPerSecond ?? cfg.script.wordsPerSecond[pinned.data.language])), legacy: false };
  if (run.script !== undefined) return { language: "english", shape: LEGACY_SHAPE, legacy: true };
  return { language: cfg.language, shape: scriptShape(cfg.script.targetSeconds, cfg.script.wordsPerSecond[cfg.language]), legacy: false };
}

/** The line every content prompt gets about the language. */
export function languageRule(language: Language): string {
  return language === "hinglish"
    ? "Write everything viewers hear or see in Hinglish: Hindi and English mixed the way Indian developers talk, in Roman script only (never Devanagari). " +
        "Tech terms, code and product names stay in English. Example: \"Socho, tumhara API call fail kyun hota hai?\""
    : "Write everything viewers hear or see in simple English.";
}

/** Applies dashboard settings to the parsed config.json (language, length, voices, engines). */
export function applySettings(raw: Record<string, unknown>, input: SettingsInput): void {
  if (input.language) raw.language = input.language;
  if (input.targetSeconds !== undefined) raw.script = { ...(raw.script as object), targetSeconds: input.targetSeconds };
  if (input.voice) raw.video = { ...(raw.video as object), voice: input.voice };
  if (input.hinglishVoice) raw.video = { ...(raw.video as object), hinglishVoice: input.hinglishVoice };
  if (input.engine) raw.video = { ...(raw.video as object), engine: input.engine };
  if (input.fishModel) raw.video = { ...(raw.video as object), fishModel: input.fishModel };
  if (input.sarvamVoice) raw.video = { ...(raw.video as object), sarvamVoice: input.sarvamVoice };
  if (input.sarvamHinglishVoice) raw.video = { ...(raw.video as object), sarvamHinglishVoice: input.sarvamHinglishVoice };
  if (input.renderer) raw.video = { ...(raw.video as object), renderer: input.renderer };
  if (input.layout) raw.video = { ...(raw.video as object), layout: input.layout };
  if (input.editStyle) raw.video = { ...(raw.video as object), editStyle: input.editStyle };
  if (input.captionStyle !== undefined) raw.video = { ...(raw.video as object), captionStyle: input.captionStyle };
  if (input.visualStyle) raw.video = { ...(raw.video as object), visualStyle: input.visualStyle };
  const llm = { provider: "claude", openaiModel: DEFAULT_OPENAI_MODEL, ...(raw.llm as object | undefined) };
  if (input.provider) raw.llm = { ...llm, provider: input.provider };
  if (input.openaiModel) raw.llm = { ...llm, ...(raw.llm as object | undefined), openaiModel: input.openaiModel };
  if (input.geminiModel) raw.llm = { ...llm, ...(raw.llm as object | undefined), geminiModel: input.geminiModel };
  if (input.claudeModel) raw.models = { ...(raw.models as object), text: input.claudeModel, research: input.claudeModel };
  if (input.videoModel) raw.models = { ...(raw.models as object), video: input.videoModel };
  if (input.reviewScript !== undefined) raw.review = { ...(raw.review as object | undefined), script: input.reviewScript };
  const template = { category: null, id: null, ...(raw.template as object | undefined) };
  if (input.category !== undefined) raw.template = { ...template, category: input.category };
  if (input.template !== undefined) raw.template = { ...template, ...(raw.template as object | undefined), id: input.template };
}

/**
 * E21: what a settings change asks for that the feature config has turned off (null: all allowed). The server answers
 * 400 with this, so a modified page can't pick a disabled provider or model.
 */
export function disabledChoice(input: SettingsInput, f: Features = features()): string | null {
  const off = (what: string) => `${what} is turned off on this site`;
  const label = (id: "voice" | "writer" | "video", p: string) => blockOf(f, id).providers[p]?.label ?? p;
  if (input.engine && !allowed("voice", input.engine, undefined, f)) return off(`The ${label("voice", input.engine)} voice`);
  if (input.fishModel && !allowed("voice", "fish", input.fishModel, f)) return off(`Fish Audio's ${input.fishModel} model`);
  if (input.provider && !allowed("writer", input.provider, undefined, f)) return off(label("writer", input.provider));
  if (input.claudeModel && !allowed("writer", "claude", input.claudeModel, f)) return off(`Claude ${input.claudeModel} for writing`);
  if (input.openaiModel && !allowed("writer", "openai", input.openaiModel, f)) return off(`OpenAI ${input.openaiModel}`);
  if (input.geminiModel && !allowed("writer", "gemini", input.geminiModel, f)) return off(`Gemini ${input.geminiModel}`);
  if (input.videoModel && !allowed("video", "claude", input.videoModel, f)) return off(`Claude ${input.videoModel} for building videos`);
  return null;
}

// ---------- run mode (the Create videos page) ----------

export const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** What the run-mode card may change (all optional; at least one). */
export const scheduleInputSchema = z
  .strictObject({
    mode: z.enum(["on-demand", "scheduled"]).optional(),
    days: z
      .array(z.enum(WEEK))
      .max(7)
      .refine((d) => new Set(d).size === d.length, { message: "a day is listed twice" })
      .optional(),
    runAt: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "time must look like 09:15" })
      .optional(),
    maxPerDay: z.int().min(1).max(10).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "nothing to change" });
export type ScheduleInput = z.infer<typeof scheduleInputSchema>;

/** Writes the run mode into config.json's ops (days kept in week order). */
export function applySchedule(raw: Record<string, unknown>, input: ScheduleInput): void {
  const change: Record<string, unknown> = { ...input };
  if (input.days) change.days = WEEK.filter((d) => input.days!.includes(d));
  raw.ops = { ...(raw.ops as object), ...change };
}

// ---------- channel profile (Profile & settings, one section at a time) ----------

const text = (max: number, min = 1) => z.string().trim().min(min, { message: "can't be empty" }).max(max, { message: `at most ${max} characters` });
const SLOT = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([01]\d|2[0-3]):[0-5]\d$/;

/** A time zone this computer's Intl knows ("Asia/Kolkata", "UTC"). */
export function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** One profile section: what its Save sends. */
export const profileInputSchema = z.discriminatedUnion("section", [
  z.strictObject({
    section: z.literal("channel"),
    values: z.strictObject({
      channel: text(80),
      handle: z.string().trim().max(60).regex(/^@?[A-Za-z0-9._-]*$/, { message: "a handle has letters, digits, . _ - only" }),
      niche: text(120),
      audience: text(200),
      description: text(2000),
    }),
  }),
  z.strictObject({
    section: z.literal("posting"),
    values: z.strictObject({
      schedule: z
        .array(z.string().regex(SLOT, { message: 'a slot looks like "Mon 19:00"' }))
        .min(1, { message: "add at least one posting slot" })
        .max(21)
        .refine((s) => new Set(s).size === s.length, { message: "a slot is listed twice" }),
      timezone: z.string().refine(validTimezone, { message: "unknown time zone (e.g. Asia/Kolkata)" }),
    }),
  }),
]);
export type ProfileInput = z.infer<typeof profileInputSchema>;

const DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const slotKey = (s: string) => DAY_ORDER.indexOf(s.slice(0, 3)) * 10000 + Number(s.slice(4).replace(":", ""));

/** Writes one profile section into the parsed config.json; other keys stay as they are. */
export function applyProfile(raw: Record<string, unknown>, input: ProfileInput): void {
  if (input.section === "channel") {
    const v = input.values;
    Object.assign(raw, { channel: v.channel, handle: v.handle && !v.handle.startsWith("@") ? `@${v.handle}` : v.handle, niche: v.niche, audience: v.audience, description: v.description });
  } else {
    raw.publish = { ...(raw.publish as object), schedule: [...input.values.schedule].sort((a, b) => slotKey(a) - slotKey(b)), timezone: input.values.timezone };
  }
}
