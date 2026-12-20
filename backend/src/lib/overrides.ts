// E37 (issue #84): the owner's per-user model overrides. Precedence everywhere:
//   admin override > the user's own choice > the feature config's default.
// Overrides are stored apart from the user's own choices (`adminOverrides` in their config), so clearing one brings
// their own choice back exactly. store.cfg() returns the config with them applied (`withOverrides`), so every job,
// scheduled or not, follows them without the agents knowing; store.rawCfg() is the user's own, for their settings.
import type { FeatureBlockId, ModelSource } from "../api/types.ts";
import { blockOf, defaultModel, features, fixedVideoChoices, fixedVoice, known, pick, resolve, writerModelOf, type Features, type SavedChoices } from "./features.ts";

export interface ModelOverride {
  provider: string;
  model: string;
  /** Who set it (the owner's email or id) and when (ISO). */
  by: string;
  at: string;
}
export interface AdminOverrides {
  audio?: ModelOverride;
  llm?: ModelOverride;
  /** Issue #95 follow-up: the Claude model that builds the video (the only video model in the config). */
  video?: ModelOverride;
}
export type OverrideField = keyof AdminOverrides;
export const OVERRIDE_FIELDS: readonly OverrideField[] = ["audio", "llm", "video"];
export const blockOfField = (field: OverrideField): FeatureBlockId => (field === "audio" ? "voice" : field === "video" ? "video" : "writer");

/** An override still names a provider + model in the config (on or off: the owner may allow a turned-off one). */
export function overrideValid(field: OverrideField, o: Pick<ModelOverride, "provider" | "model">, f: Features = features()): boolean {
  return known(blockOfField(field), o.provider, o.model, f);
}

/** The models a job may use for its user even when they are off for everyone (features.ts setAdminAllow). */
export function allowListOf(o: AdminOverrides | undefined, f: Features = features()): { id: FeatureBlockId; provider: string; model: string }[] {
  return OVERRIDE_FIELDS.flatMap((field) => {
    const v = o?.[field];
    return v && overrideValid(field, v, f) ? [{ id: blockOfField(field), provider: v.provider, model: v.model }] : [];
  });
}

type WithOverrides = SavedChoices & { adminOverrides?: AdminOverrides };

/**
 * The config a user's videos run with: each valid override written into the fields the agents read
 * (`video.engine` + `video.fishModel`; `llm.provider` + that provider's model field, `models.text` for Claude).
 * An override no longer in the config is ignored (the user's own choice, else the default, applies).
 */
export function withOverrides<C extends WithOverrides>(cfg: C, f: Features = features()): C {
  const o = cfg.adminOverrides;
  const base = fixedVideoChoices(cfg, f); // issue #95: the video model and engine are the config's, never the user's
  const voice = fixedVoice(base.video, f); // issue #104: no voice picker = the default voice (before any override)
  const v = o?.video && overrideValid("video", o.video, f) ? o.video : undefined;
  if (!o?.audio && !o?.llm && !v) return voice === base.video ? base : { ...base, video: voice };
  const out = structuredClone(base);
  out.video = { ...out.video, ...voice };
  if (v) out.models = { ...out.models, video: v.model }; // the admin's video model applies after the config default
  const a = o?.audio;
  if (a && overrideValid("audio", a, f)) {
    out.video = { ...out.video, engine: a.provider, ...(a.provider === "fish" ? { fishModel: a.model } : {}) };
  }
  const l = o?.llm;
  if (l && overrideValid("llm", l, f)) {
    out.llm = { ...out.llm, provider: l.provider } as C["llm"];
    if (l.provider === "claude") out.models = { ...out.models, text: l.model };
    else if (l.provider === "openai") out.llm.openaiModel = l.model;
    else if (l.provider === "gemini") out.llm.geminiModel = l.model;
  }
  return out;
}

export interface EffectiveModel {
  provider: string;
  model: string;
  source: ModelSource;
  /** The override names a provider/model that is no longer in the config: the user's choice or the default applies. */
  invalid?: boolean;
}

/** The voice model a user's own settings name (null: never chosen, i.e. the default applies). */
function ownAudio(cfg: SavedChoices): { provider: string; model: string | undefined } {
  return { provider: cfg.video.engine, model: cfg.video.engine === "fish" ? cfg.video.fishModel : undefined };
}

/**
 * E37: the effective audio and LLM model of one user and where each comes from, for the admin page and the user's
 * locked fields. `cfg` is the user's OWN config (store.rawCfg()), with `adminOverrides`.
 */
export function resolveUserModels(cfg: WithOverrides, f: Features = features()): { audio: EffectiveModel; llm: EffectiveModel; video: EffectiveModel } {
  cfg = { ...cfg, video: fixedVoice(cfg.video, f) }; // issue #104
  const own = resolve(cfg, f);
  const defaults = { voice: pick("voice", undefined, undefined, f), writer: pick("writer", undefined, undefined, f) };
  const one = (field: OverrideField, ownChoice: { provider: string; model: string }, saidProvider: string, saidModel: string | undefined): EffectiveModel => {
    const o = cfg.adminOverrides?.[field];
    if (o && overrideValid(field, o, f)) return { provider: o.provider, model: o.model, source: "admin" };
    const def = defaults[blockOfField(field) as "voice" | "writer"];
    // "User's choice" when what they saved is what runs; else the platform default (never chosen, or turned off).
    const chosen = ownChoice.provider === saidProvider && (saidModel === undefined || ownChoice.model === saidModel);
    const isDefault = ownChoice.provider === def.provider && ownChoice.model === def.model;
    return { ...ownChoice, source: chosen && !isDefault ? "user" : "default", ...(o ? { invalid: true } : {}) };
  };
  const audioOwn = ownAudio(cfg);
  // The video model is never the user's choice: the config's default, or the admin's override.
  const videoDefault = { provider: "claude", model: defaultModel(blockOf(f, "video"), "claude") };
  const ov = cfg.adminOverrides?.video;
  const video: EffectiveModel = ov && overrideValid("video", ov, f)
    ? { provider: "claude", model: ov.model, source: "admin" }
    : { ...videoDefault, source: "default", ...(ov ? { invalid: true } : {}) };
  return {
    audio: one("audio", { provider: own.engine, model: own.engine === "fish" ? own.fishModel : pick("voice", own.engine, undefined, f).model }, audioOwn.provider, audioOwn.model),
    llm: one("llm", own.writer, cfg.llm.provider, writerModelOf(cfg, cfg.llm.provider)),
    video,
  };
}

/** Every provider/model of a block, on or off, with its price: the admin's options. */
export function overrideOptions(field: OverrideField, f: Features = features()) {
  return Object.entries(blockOf(f, blockOfField(field)).providers).flatMap(([pid, p]) =>
    Object.entries(p.models).map(([mid, m]) => ({
      provider: pid,
      providerLabel: p.label,
      model: mid,
      label: m.label ?? mid,
      enabled: !!p.enabled && !!m.enabled,
      ...(m.tag ? { tag: m.tag } : {}),
      ...(m.price ? { price: `$${m.price.in} in / $${m.price.out} out per 1M tokens` } : {}),
    })),
  );
}

/** "Fish Audio S3 Pro (free)" for the audit log and the page. */
export function modelLabel(field: OverrideField, provider: string, model: string, f: Features = features()): string {
  const p = blockOf(f, blockOfField(field)).providers[provider];
  return p ? `${p.label} ${p.models[model]?.label ?? model}` : `${provider}:${model}`;
}

/**
 * E37: the voice settings a video speaks with: the profile's, with the voice model the run was started with
 * (`run.voiceModel`, kept by cli.ts when the run is made), so a later override or change applies to new videos only.
 */
export function voiceOf<V extends { engine: string; fishModel?: string }>(video: V, run: object): V {
  const s = (run as { voiceModel?: { engine?: unknown; fishModel?: unknown } }).voiceModel;
  if (!s || typeof s.engine !== "string") return video;
  return { ...video, engine: s.engine, ...(typeof s.fishModel === "string" ? { fishModel: s.fishModel } : {}) };
}
