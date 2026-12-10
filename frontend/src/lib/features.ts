// E21: what the settings pages may offer, from GET /api/config/public (the backend's features.yml, sanitized).
// Pure helpers: which sections show, the providers and models to choose from, and whether a choice is fixed.
import type { PublicBlock, PublicFeatures, PublicModel, PublicProvider, SectionId } from "@contract";

/** A section shows unless the config hides it. */
export const visible = (f: PublicFeatures, id: SectionId): boolean => f.sections[id] !== false;

/** The provider the config picks first. */
export const defaultProvider = (b: PublicBlock): PublicProvider | undefined => b.providers.find((p) => p.default) ?? b.providers[0];

/** A provider's enabled models (none when the provider is off). */
export const modelsOf = (b: PublicBlock, providerId: string): PublicModel[] => b.providers.find((p) => p.id === providerId)?.models ?? [];

/** A provider's default model id. */
export const defaultModel = (b: PublicBlock, providerId: string): string | undefined => {
  const ms = modelsOf(b, providerId);
  return (ms.find((m) => m.default) ?? ms[0])?.id;
};

/** The saved choice if it is still offered, else the config's default (what the backend runs, too). */
export function current(b: PublicBlock, providerId: string, saved: string | undefined): string | undefined {
  return modelsOf(b, providerId).some((m) => m.id === saved) ? saved : defaultModel(b, providerId);
}

/** The only option when there is exactly one: shown as a read-only field, not a one-item dropdown. */
export const fixed = <T>(options: readonly T[]): T | null => (options.length === 1 ? options[0]! : null);

/** An option's text in a dropdown: its label, and its tag in brackets ("Haiku 5.5 (Most affordable)"). */
export const optionText = (o: { label: string; tag?: string }): string => (o.tag ? `${o.label} (${o.tag})` : o.label);

/** Everything on: what the dashboard assumes before the config arrives in tests, and with an older backend. */
export const OPEN: PublicFeatures = {
  sections: new Proxy({} as Record<SectionId, boolean>, { get: () => true }),
  voice: { providers: [] },
  writer: { providers: [] },
  video: { providers: [] },
  cloneProviders: ["fish", "sarvam"],
};

/** The Profile sections a deep link may name (/dashboard/profile?sec=<id>), and the setting section each one is. */
export const PROFILE_SECTIONS: Record<string, { id: string; section: SectionId }> = {
  youtube: { id: "yt", section: "youtubeStatusBadge" },
  channel: { id: "pv", section: "channelProfile" },
  video: { id: "vset", section: "videoSettings" },
  audio: { id: "aset", section: "audioSettings" },
  clone: { id: "a-clone", section: "cloneVoice" },
  telegram: { id: "conns", section: "telegramBot" },
  keys: { id: "conns", section: "apiKeys" },
  ai: { id: "conns", section: "aiWriter" },
};

/** Where a deep link to a Profile section goes: its element id, or null when it is hidden or unknown. */
export function sectionTarget(f: PublicFeatures, sec: string | null): string | null {
  const t = sec ? PROFILE_SECTIONS[sec] : undefined;
  return t && visible(f, t.section) ? t.id : null;
}

/** E23: every enabled writer model, for "Write with" on Create: value "provider:model", text "Claude · Haiku 5.5 (Most affordable)". */
export function writerChoices(b: PublicBlock): { value: string; text: string }[] {
  return b.providers.flatMap((p) => p.models.map((m) => ({ value: `${p.id}:${m.id}`, text: `${p.label} · ${optionText(m)}` })));
}

/** E23: "claude:haiku" back into the body's writer; "" (my AI settings) or anything else is undefined. */
export function writerOfChoice(v: string): { provider: string; model: string } | undefined {
  const i = v.indexOf(":");
  return i > 0 && i < v.length - 1 ? { provider: v.slice(0, i), model: v.slice(i + 1) } : undefined;
}
