// E21 · the feature config (backend/config/features.yml): which voice providers, AI models and settings sections the
// app offers. The ONLY module that reads the file. Loaded and checked once at start-up (cli.ts): an invalid file stops
// the server with one clear message. Everything that picks a provider or model asks here (`resolve`), so a disabled
// option is never offered and never called. No secret values in the file: only env var names (apiKeyEnv).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import type { FeatureBlockId, PublicBlock, PublicFeatures, SectionId } from "../api/types.ts";
import { FISH_MODEL_IDS, SARVAM_MODEL, VOICE_ENGINE_IDS, CLONE_PROVIDERS, type CloneProvider, type VoiceEngineId } from "./voices.ts";
import { CLONE_LANGUAGE_CODES, type CloneLanguageCode } from "./clonescripts.ts";

/** Every settings section with a visibility flag (the file must list all of them). */
export const SECTION_IDS = [
  "youtubeStatusBadge", "youtubeConnection", "apiKeys", "aiWriter", "telegramBot", "channelProfile", "posting",
  "videoSettings", "audioSettings", "cloneVoice", "voiceSamples", "runMode", "ideas", "setupPage", "editingStyle", "recordingStudio",
  "downloadPack", "linkedin", "voicePicker", "instagramConnection", "unifiedApp",
] as const satisfies readonly SectionId[];

/** The Claude CLI's model aliases (each runs the newest model of its tier). */
export const CLAUDE_ALIASES = ["haiku", "sonnet", "opus"] as const;
/** The AI providers that can write (the text steps). */
export const WRITER_PROVIDERS = ["claude", "openai", "gemini"] as const;
export type WriterProvider = (typeof WRITER_PROVIDERS)[number];

const MODEL_NAME = /^[a-z0-9][a-z0-9._:-]{1,60}$/;

/** What each block's providers and models may be: ids the code knows how to call. */
const KNOWN: Record<FeatureBlockId, Record<string, (model: string) => boolean>> = {
  voice: {
    fish: (m) => (FISH_MODEL_IDS as readonly string[]).includes(m),
    kokoro: (m) => m === "kokoro-82m",
    google: (m) => m === "chirp3-hd",
    sarvam: (m) => m === SARVAM_MODEL,
  } satisfies Record<VoiceEngineId, (m: string) => boolean>,
  writer: {
    claude: (m) => (CLAUDE_ALIASES as readonly string[]).includes(m),
    openai: (m) => MODEL_NAME.test(m),
    gemini: (m) => MODEL_NAME.test(m),
  } satisfies Record<WriterProvider, (m: string) => boolean>,
  video: { claude: (m) => (CLAUDE_ALIASES as readonly string[]).includes(m) },
};

const option = z.strictObject({
  enabled: z.boolean(),
  default: z.boolean().optional(),
  label: z.string().min(1).max(60).optional(),
  tag: z.string().min(1).max(30).optional(),
  /** USD per 1M tokens (AI models): used for each run's cost. */
  price: z.strictObject({ in: z.number().nonnegative(), out: z.number().nonnegative() }).optional(),
});
const provider = z.strictObject({
  enabled: z.boolean(),
  default: z.boolean().optional(),
  label: z.string().min(1).max(60),
  /** The NAME of the env var holding this provider's key (never the key). */
  apiKeyEnv: z.string().regex(/^[A-Z][A-Z0-9_]*$/, "an env var name like FISH_AUDIO_API_KEY (never the key itself)").optional(),
  models: z.record(z.string(), option),
});
const providers = z.record(z.string(), provider);

export const featuresSchema = z.strictObject({
  audio: z.strictObject({
    voice: z.strictObject({
      providers,
      cloneProviders: z.array(z.enum(CLONE_PROVIDERS)).default([]),
      /** Issue #87: the languages a user may record their voice clone in, in this order; one clone per language. */
      cloneLanguages: z.array(z.enum(CLONE_LANGUAGE_CODES)).min(1).default(["en-IN", "hi-IN"]),
    }),
    /** E32 (issue #16): Recording Studio's transcription (word timestamps): OpenAI's model, its price, its key. */
    transcribe: z
      .strictObject({
        model: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,60}$/),
        pricePerMinute: z.number().nonnegative(),
        apiKeyEnv: z.string().regex(/^[A-Z][A-Z0-9_]*$/, "an env var name like OPENAI_API_KEY (never the key itself)"),
      })
      .default({ model: "whisper-1", pricePerMinute: 0.006, apiKeyEnv: "OPENAI_API_KEY" }),
  }),
  ai: z.strictObject({
    writer: z.strictObject({
      providers,
      webSearch: z.partialRecord(z.enum(WRITER_PROVIDERS), z.number().nonnegative()).default({}),
      /** E23: who writes when the chosen AI keeps failing (rate limits, outages), in order; skipped when off or keyless. */
      fallback: z.array(z.enum(WRITER_PROVIDERS)).default([]),
    }),
    video: z.strictObject({ providers }),
  }),
  /** S40.2: the web research brief: how many web searches one video's research may make, and when a fact is dated. */
  research: z
    .strictObject({
      web: z.strictObject({
        maxSearches: z.int().min(1).max(10).default(6),
        freshDays: z.int().positive().default(365),
      }),
    })
    .default({ web: { maxSearches: 6, freshDays: 365 } }),
  /** S41.8 (E41, issue #94): the speed and cost targets `timings --check` holds the last runs to. */
  performance: z
    .strictObject({
      targetMinutes: z.number().positive().max(60),
      maxCostUsd: z.number().positive(),
    })
    .default({ targetMinutes: 5, maxCostUsd: 0.5 }),
  keys: z.strictObject({ mode: z.enum(["platform", "own"]) }),
  platforms: z
    .strictObject(Object.fromEntries((["youtube", "instagram", "linkedin", "x"] as const).map((p) => [p, z.enum(["open", "checking", "soon"]).default("open")])) as Record<"youtube" | "instagram" | "linkedin" | "x", z.ZodDefault<z.ZodEnum<{ open: "open"; checking: "checking"; soon: "soon" }>>>)
    .default({ youtube: "open", instagram: "open", linkedin: "open", x: "open" }),
  sections: z.strictObject(Object.fromEntries(SECTION_IDS.map((id) => [id, z.strictObject({ visible: z.boolean() })])) as Record<SectionId, z.ZodObject<{ visible: z.ZodBoolean }>>),
});
export type Features = z.infer<typeof featuresSchema>;
type Block = { providers: Features["ai"]["video"]["providers"] };

export const blockOf = (f: Features, id: FeatureBlockId): Block => (id === "voice" ? f.audio.voice : id === "writer" ? f.ai.writer : f.ai.video);

/** Strings that look like a key or token: the file must only ever name env vars. */
const KEY_LIKE = [/\bsk-[A-Za-z0-9_-]{8,}/, /AIza[0-9A-Za-z_-]{10,}/, /GOCSPX-/, /\b\d{6,}:[A-Za-z0-9_-]{20,}/, /^[A-Za-z0-9_\-+/=]{40,}$/];

function strings(v: unknown, path = ""): [string, string][] {
  if (typeof v === "string") return [[path, v]];
  if (Array.isArray(v)) return v.flatMap((x, i) => strings(x, `${path}[${i}]`));
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => [...(KEY_LIKE.some((r) => r.test(k)) ? [[`${path}.${k}`, k] as [string, string]] : []), ...strings(x, path ? `${path}.${k}` : k)]);
  return [];
}

/** Objects merge key by key; anything else in the override replaces the base. */
export function deepMerge(base: unknown, over: unknown): unknown {
  if (base && over && typeof base === "object" && typeof over === "object" && !Array.isArray(base) && !Array.isArray(over)) {
    const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
    for (const [k, v] of Object.entries(over)) out[k] = k in out ? deepMerge(out[k], v) : v;
    return out;
  }
  return over === undefined ? base : over;
}

/** The checks a schema can't express: known ids, one enabled default per list, no key-looking values. */
export function problems(f: Features, raw: unknown): string[] {
  const out: string[] = [];
  for (const [path, s] of strings(raw)) if (KEY_LIKE.some((r) => r.test(s))) out.push(`${path} looks like a key or token: name its env var (apiKeyEnv) instead, never the value`);
  for (const id of ["voice", "writer", "video"] as const) {
    const known = KNOWN[id];
    const ps = Object.entries(blockOf(f, id).providers);
    for (const [pid, p] of ps) {
      const where = `${id === "voice" ? "audio.voice" : `ai.${id}`}.providers.${pid}`;
      const can = known[pid];
      if (!can) {
        out.push(`${where}: unknown provider (this block knows ${Object.keys(known).join(", ")})`);
        continue;
      }
      for (const m of Object.keys(p.models)) if (!can(m)) out.push(`${where}.models.${m}: not a model this provider can use`);
      const models = Object.entries(p.models);
      if (models.length === 0) out.push(`${where}: list at least one model`);
      const defaults = models.filter(([, m]) => m.default);
      if (defaults.length !== 1) out.push(`${where}: exactly one model needs default: true (found ${defaults.length})`);
      if (p.enabled) {
        if (!models.some(([, m]) => m.enabled)) out.push(`${where}: enabled, but none of its models is`);
        else if (defaults.length === 1 && !defaults[0]![1].enabled) out.push(`${where}.models.${defaults[0]![0]}: the default model is disabled`);
      }
    }
    const enabled = ps.filter(([, p]) => p.enabled);
    if (enabled.length === 0) out.push(`${id}: enable at least one provider`);
    const defaults = ps.filter(([, p]) => p.default);
    if (defaults.length !== 1) out.push(`${id}: exactly one provider needs default: true (found ${defaults.length})`);
    else if (!defaults[0]![1].enabled) out.push(`${id}: the default provider ${defaults[0]![0]} is disabled`);
  }
  return out;
}

export interface LoadOptions {
  /** Where features.yml lives (default backend/config). */
  dir?: string;
  env?: NodeJS.ProcessEnv;
}

export const FEATURES_DIR = join(import.meta.dirname, "..", "..", "config");

/** Reads features.yml (+ features.<FEATURES_ENV>.yml), validates it, and throws one clear error if anything is wrong. */
export function loadFeatures(opts: LoadOptions = {}): Features {
  const dir = opts.dir ?? FEATURES_DIR;
  const envName = (opts.env ?? process.env).FEATURES_ENV?.trim();
  const read = (file: string, required: boolean): unknown => {
    const path = join(dir, file);
    if (!existsSync(path)) {
      if (required) throw new Error(`Feature config missing: ${path}`);
      return undefined;
    }
    try {
      return parse(readFileSync(path, "utf8"));
    } catch (e) {
      throw new Error(`Feature config ${file} isn't valid YAML: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }
  };
  let raw = read("features.yml", true);
  if (envName) {
    if (!/^[a-z0-9-]{1,30}$/.test(envName)) throw new Error(`FEATURES_ENV must be a short name like production (got "${envName}")`);
    raw = deepMerge(raw, read(`features.${envName}.yml`, false));
  }
  const parsed = featuresSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`Feature config (backend/config/features.yml) is invalid:\n${z.prettifyError(parsed.error)}`);
  const list = problems(parsed.data, raw);
  if (list.length) throw new Error(`Feature config (backend/config/features.yml) is invalid:\n- ${list.join("\n- ")}`);
  return parsed.data;
}

let current: Features | null = null;

/** The loaded config (loaded on first use; cli.ts loads it at start-up so a bad file stops everything). */
export function features(): Features {
  current ??= loadFeatures();
  return current;
}

/** Tests: use this config instead of the file (null: back to the file). */
export function setFeatures(f: Features | null): void {
  current = f;
}

/**
 * Everything on: every provider and model enabled, every section shown, each user's own keys. The file's defaults
 * stay. For the unit tests (test/setup.ts) and the e2e fixture, which test each feature, not this site's choices.
 */
export function openFeatures(f: Features = loadFeatures()): Features {
  const o = structuredClone(f);
  for (const b of [o.audio.voice, o.ai.writer, o.ai.video])
    for (const pr of Object.values(b.providers)) {
      pr.enabled = true;
      for (const m of Object.values(pr.models)) m.enabled = true;
    }
  o.audio.voice.cloneProviders = ["fish", "sarvam"];
  o.audio.voice.cloneLanguages = [...CLONE_LANGUAGE_CODES];
  for (const id of SECTION_IDS) o.sections[id] = { visible: true };
  o.sections.unifiedApp = { visible: false }; // E45: a different app, not one more section; its own tests turn it on
  o.platforms = { youtube: "open", instagram: "open", linkedin: "open", x: "open" };
  o.keys = { mode: "own" };
  o.ai.writer.fallback = []; // E23: one AI per test unless a test sets a chain
  return o;
}

// ---------- choosing ----------

export const sectionVisible = (id: SectionId, f: Features = features()): boolean => f.sections[id].visible;

const enabledProvider = (b: Block, id: string | undefined) => (id && b.providers[id]?.enabled ? id : undefined);
export const defaultProvider = (b: Block): string => Object.entries(b.providers).find(([, p]) => p.enabled && p.default)![0];
export const defaultModel = (b: Block, pid: string): string => Object.entries(b.providers[pid]!.models).find(([, m]) => m.default)![0];

/**
 * E37 (issue #84): models the owner assigned to THIS process's user with an admin override, offered to them even when
 * turned off for everyone. Set only by a job (cli.ts) from the user's own `adminOverrides`, never from a user's input;
 * the API process never sets it, so a user's own save of a turned-off model is still refused.
 */
let adminAllow: { id: FeatureBlockId; provider: string; model: string }[] = [];
export function setAdminAllow(list: { id: FeatureBlockId; provider: string; model: string }[]): void {
  adminAllow = list;
}
const adminAllowed = (id: FeatureBlockId, provider: string, model?: string) =>
  adminAllow.some((a) => a.id === id && a.provider === provider && (model === undefined || a.model === model));

/** E37: whether a provider (and model) exists in the block at all, enabled or not: what an admin override may name. */
export function known(id: FeatureBlockId, providerId: string, model: string, f: Features = features()): boolean {
  return !!blockOf(f, id).providers[providerId]?.models[model];
}

/** Whether this provider (and model, if given) is enabled in the block (or allowed for this user by the owner, E37). */
export function allowed(id: FeatureBlockId, providerId: string, model?: string, f: Features = features()): boolean {
  const p = blockOf(f, id).providers[providerId];
  if (p && model !== undefined && p.models[model] && adminAllowed(id, providerId, model)) return true;
  return !!p?.enabled && (model === undefined || !!p.models[model]?.enabled);
}

/** The provider and model to use: the wanted ones if enabled, else that provider's default model, else the block's default. */
export function pick(id: FeatureBlockId, wantProvider: string | undefined, wantModel: string | undefined, f: Features = features()): { provider: string; model: string } {
  const b = blockOf(f, id);
  // E37: the owner's override for this user wins even when that provider or model is off for everyone.
  if (wantProvider && wantModel && b.providers[wantProvider]?.models[wantModel] && adminAllowed(id, wantProvider, wantModel)) return { provider: wantProvider, model: wantModel };
  const provider = enabledProvider(b, wantProvider) ?? defaultProvider(b);
  const model = wantModel && b.providers[provider]!.models[wantModel]?.enabled ? wantModel : defaultModel(b, provider);
  return { provider, model };
}

/** The model a provider would use: the wanted one if enabled, else its default; a provider that's off keeps the wanted one. */
export function modelFor(id: FeatureBlockId, providerId: string, want: string | undefined, f: Features = features()): string {
  return allowed(id, providerId, undefined, f) ? pick(id, providerId, want, f).model : (want ?? "");
}

/** The price of a model (USD per 1M tokens), if the file gives one. */
export function priceOf(id: FeatureBlockId, providerId: string, model: string, f: Features = features()): { in: number; out: number } | undefined {
  return blockOf(f, id).providers[providerId]?.models[model]?.price;
}

/**
 * A writer model's price for the cost lines: its own price, else the provider's default model's (a model the file
 * doesn't list, e.g. an older saved one, is costed like the default, never as free).
 */
export function tokenPrice(providerId: WriterProvider, model: string, f: Features = features()): { in: number; out: number } {
  const p = f.ai.writer.providers[providerId];
  const own = p?.models[model]?.price;
  if (own) return own;
  const def = p && Object.values(p.models).find((m) => m.default)?.price;
  return def ?? { in: 0, out: 0 };
}

/** USD per web search for a writer provider. */
/** S40.2: the research brief's search budget and freshness window. */
export const researchWeb = (f: Features = features()) => f.research.web;

export const webSearchUsd = (p: WriterProvider, f: Features = features()): number => f.ai.writer.webSearch[p] ?? 0.01;

/** Issue #87: the recording languages on offer for a voice clone. */
export const cloneLanguagesOn = (f: Features = features()): CloneLanguageCode[] => [...f.audio.voice.cloneLanguages];

/** The clone providers on offer: listed for cloning and enabled as a voice. */
export const cloneProvidersOn = (f: Features = features()): CloneProvider[] => f.audio.voice.cloneProviders.filter((p) => f.audio.voice.providers[p]?.enabled);

/** The env var names of every enabled provider's key (voice, writer, video): what the site pays with in platform mode. */
export function providerKeyNames(f: Features = features()): string[] {
  const names = new Set<string>();
  for (const id of ["voice", "writer", "video"] as const)
    for (const p of Object.values(blockOf(f, id).providers)) if (p.enabled && p.apiKeyEnv) names.add(p.apiKeyEnv);
  // E32: Recording Studio's transcription key, while the studio is shown.
  if (f.sections.recordingStudio.visible) names.add(f.audio.transcribe.apiKeyEnv);
  return [...names];
}

/**
 * Whether a key a user saved may be used in their jobs: in platform mode the site's keys replace theirs; Telegram and
 * their own Google app only while those sections are shown.
 */
export function savedKeyUsable(name: string, f: Features = features()): boolean {
  if (name.startsWith("TELEGRAM_")) return f.sections.telegramBot.visible;
  if (name.startsWith("YT_")) return f.sections.youtubeConnection.visible;
  return f.keys.mode === "own";
}

/**
 * Issue #104: while the voicePicker section is hidden, users don't pick a voice provider or model: every video speaks
 * with the config's default voice (Fish Audio + its default model; Kokoro until they record their voice). The saved
 * choice is left as it is, so showing the section again brings it back. Admin overrides apply on top (overrides.ts).
 */
export function fixedVoice<V extends { engine: string; fishModel?: string }>(video: V, f: Features = features()): V {
  if (f.sections.voicePicker.visible) return video;
  const d = pick("voice", undefined, undefined, f);
  return { ...video, engine: d.provider, ...(d.provider === "fish" ? { fishModel: d.model } : {}) };
}

/**
 * Issue #95: the video model (the Claude model that builds each video) and the video engine (`video.renderer`) are
 * not user choices: every video uses the feature config's default model and the only renderer. A saved choice in the
 * user's config is left in the database but never read. Admin overrides and the renderer list are the place to change it.
 * TODO(#95): remove the saved `models.video` / `video.renderer` fields from user configs once nothing reads them.
 */
export function fixedVideoChoices<C extends object>(cfg: C, f: Features = features()): C {
  const c = cfg as unknown as { models: { video: string }; video: { renderer?: string } };
  const model = defaultModel(blockOf(f, "video"), "claude");
  const renderer = "remotion"; // the only renderer (RENDERERS in lib/settings.ts)
  if (c.models.video === model && c.video.renderer === renderer) return cfg;
  return { ...c, models: { ...c.models, video: model }, video: { ...c.video, renderer } } as unknown as C;
}

// ---------- saved settings ----------

/** The parts of a user's settings that name a provider or model. */
export interface SavedChoices {
  video: { engine: string; fishModel?: string };
  llm: { provider: string; openaiModel: string; geminiModel?: string };
  models: { text: string; research: string; video: string };
}

/** The writer model a user's settings name for a provider. */
export function writerModelOf(cfg: SavedChoices, provider: string): string | undefined {
  return provider === "claude" ? cfg.models.text : provider === "openai" ? cfg.llm.openaiModel : provider === "gemini" ? cfg.llm.geminiModel : undefined;
}

/** What a user's settings actually run with: every disabled choice replaced by its default. */
export function resolve(cfg: SavedChoices, f: Features = features()) {
  const voice = pick("voice", cfg.video.engine, cfg.video.engine === "fish" ? cfg.video.fishModel : undefined, f);
  const writer = pick("writer", cfg.llm.provider, writerModelOf(cfg, cfg.llm.provider), f);
  const video = pick("video", "claude", cfg.models.video, f);
  // Research runs on the writer's Claude model when Claude writes; otherwise on Claude's default (genre and research).
  const research = pick("writer", "claude", cfg.models.research, f);
  return {
    engine: voice.provider as VoiceEngineId,
    fishModel: pick("voice", "fish", cfg.video.fishModel, f).model,
    writer: { provider: writer.provider as WriterProvider, model: writer.model },
    research: research.model,
    video: video.model,
  };
}

/**
 * The changes that bring saved settings in line with the config, as [path, from, to] (empty: nothing to change).
 * Only what is set and now disabled moves; choices for providers that are off stay as they are (they're unused).
 */
export function staleChoices(cfg: SavedChoices, f: Features = features()): [string, string, string][] {
  const out: [string, string, string][] = [];
  const r = resolve(cfg, f);
  if (r.engine !== cfg.video.engine) out.push(["video.engine", cfg.video.engine, r.engine]);
  if (allowed("voice", "fish", undefined, f) && cfg.video.fishModel !== undefined && r.fishModel !== cfg.video.fishModel) out.push(["video.fishModel", cfg.video.fishModel, r.fishModel]);
  if (r.writer.provider !== cfg.llm.provider) out.push(["llm.provider", cfg.llm.provider, r.writer.provider]);
  const writerModel = (p: WriterProvider, saved: string | undefined, path: string) => {
    if (!allowed("writer", p, undefined, f)) return;
    const m = pick("writer", p, saved, f).model;
    if (saved !== m) out.push([path, saved ?? "(none)", m]);
  };
  writerModel("claude", cfg.models.text, "models.text");
  writerModel("openai", cfg.llm.openaiModel, "llm.openaiModel");
  writerModel("gemini", cfg.llm.geminiModel, "llm.geminiModel");
  if (allowed("writer", "claude", undefined, f) && r.research !== cfg.models.research) out.push(["models.research", cfg.models.research, r.research]);
  if (r.video !== cfg.models.video) out.push(["models.video", cfg.models.video, r.video]);
  return out;
}

/** Every choice at the config's defaults: what a new user starts with. */
export function defaultChoices(f: Features = features()): SavedChoices {
  const voice = blockOf(f, "voice");
  const writer = blockOf(f, "writer");
  const engine = defaultProvider(voice);
  const model = (p: string) => (writer.providers[p] ? defaultModel(writer, p) : "");
  return {
    video: { engine, ...(voice.providers.fish ? { fishModel: defaultModel(voice, "fish") } : {}) },
    llm: { provider: defaultProvider(writer), openaiModel: model("openai"), geminiModel: model("gemini") },
    models: { text: model("claude"), research: model("claude"), video: defaultModel(blockOf(f, "video"), "claude") },
  };
}

/** Applies staleChoices to a raw config object (for store.updateConfig). */
export function applyChoices(raw: Record<string, unknown>, changes: [string, string, string][]): void {
  for (const [path, , to] of changes) {
    const [top, key] = path.split(".") as [string, string];
    raw[top] = { ...(raw[top] as object | undefined), [key]: to };
  }
}

/**
 * E21: a user's saved choices that are now disabled move to the defaults and are saved, with one line saying so.
 * Runs on the user's first /api/state and at the start of every job, so scheduled runs follow it too.
 */
export async function syncSaved(store: { cfg(): SavedChoices; rawCfg?(): SavedChoices; updateConfig(change: (raw: Record<string, unknown>) => void): Promise<unknown> }, f: Features = features()): Promise<string[]> {
  // E37: the user's OWN choices (never the admin's override, which may name a model turned off for everyone).
  const changes = staleChoices(store.rawCfg?.() ?? store.cfg(), f);
  if (!changes.length) return [];
  await store.updateConfig((raw) => applyChoices(raw, changes));
  return changes.map(([path, from, to]) => `${path} ${from} is turned off on this site: now ${to}`);
}

// ---------- what the browser may see ----------

function publicBlock(b: Block): PublicBlock {
  return {
    providers: Object.entries(b.providers)
      .filter(([, p]) => p.enabled)
      .map(([id, p]) => ({
        id,
        label: p.label,
        default: !!p.default,
        models: Object.entries(p.models)
          .filter(([, m]) => m.enabled)
          .map(([mid, m]) => ({ id: mid, label: m.label ?? mid, default: !!m.default, ...(m.tag ? { tag: m.tag } : {}) })),
      })),
  };
}

/** GET /api/config/public: built field by field, so env var names, prices, disabled options and the key mode never leave. */
export function publicFeatures(f: Features = features()): PublicFeatures {
  return {
    sections: Object.fromEntries(SECTION_IDS.map((id) => [id, f.sections[id].visible])) as Record<SectionId, boolean>,
    voice: publicBlock(f.audio.voice),
    writer: publicBlock(f.ai.writer),
    video: publicBlock(f.ai.video),
    cloneProviders: cloneProvidersOn(f),
  };
}

/**
 * E23: a model's name for people ("Haiku 5.5"; with the provider: "Claude · Haiku 5.5"), from the writer and video
 * blocks; the id itself for a model the config no longer lists.
 */
export function modelLabel(provider: string, model: string, withProvider = false, f: Features = features()): string {
  for (const b of [f.ai.writer, f.ai.video]) {
    const p = b.providers[provider];
    const m = p?.models[model];
    if (p && m) return withProvider ? `${p.label} · ${m.label ?? model}` : (m.label ?? model);
  }
  return withProvider ? `${provider} · ${model}` : model;
}
