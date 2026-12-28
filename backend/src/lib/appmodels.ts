// E58 S58.6 (#246): the models a user may pick, from features.yml. Off, or without its key: not shown. Never money.
import type { AppModel, AppModels, ModelQuick } from "../api/types.ts";
import { sectionVisible, type Features } from "./features.ts";

type Env = Record<string, string | undefined>;
const LEVELS = [
  { max: 1, price: "low price", quality: "good" },
  { max: 8, price: "medium price", quality: "great" },
  { max: Infinity, price: "high price", quality: "best" },
] as const;
/** The voices that speak only English and Hindi. */
const ENGLISH_HINDI = ["kokoro", "google", "sarvam"];

/** MODELS_HIGH_BY_PLAN=true hides the high price ones until plans exist (E59): Imran has not decided. */
type Block = Pick<Features["audio"]["voice"], "providers">;
function list(block: Block, env: Env, only?: (provider: string, model: string) => boolean): (AppModel & { out: number })[] {
  return Object.entries(block.providers).flatMap(([provider, p]) =>
    !p.enabled || (p.apiKeyEnv && !env[p.apiKeyEnv]?.trim() && !(provider === "claude" && env.CLAUDE_CODE_OAUTH_TOKEN))
      ? []
      : Object.entries(p.models)
          .filter(([model, m]) => m.enabled && (!only || only(provider, model)))
          .flatMap(([model, m]) => {
            const level = m.price ? LEVELS.find((l) => m.price!.out < l.max)! : null;
            if (level?.price === "high price" && env.MODELS_HIGH_BY_PLAN === "true") return [];
            const name = m.label && m.label !== p.label ? m.label : p.label;
            return [{ id: `${provider}/${model}`, label: level ? `${name}: ${level.quality}, ${level.price}` : `${name}${m.tag ? `: ${m.tag}` : ""}`, out: m.price?.out ?? 0 }];
          }),
  );
}

export interface Picked {
  writer: string;
  voice: string;
}

/** `off`: models the owner turned off for customers (E60). */
export function appModels(f: Features, env: Env, picked: Picked, language: { code: string; name: string }, off: string[] = []): AppModels {
  const offered = <T extends { id: string }>(all: T[]) => all.filter((m) => !off.includes(m.id));
  const writers = offered(list(f.ai.writer, env));
  // #104: without the voice picker everyone speaks with the default voice, so only that one is offered.
  const voices = offered(list(f.audio.voice, env, sectionVisible("voicePicker", f) ? undefined : (p, m) => `${p}/${m}` === picked.voice));
  const byPrice = [...writers].sort((a, b) => a.out - b.out);
  const free = voices.find((v) => v.id.startsWith("kokoro/"));
  const usual = (all: AppModel[], block: Block) => all.find((m) => Object.entries(block.providers).some(([p, x]) => x.default && Object.entries(x.models).some(([id, o]) => o.default && m.id === `${p}/${id}`))) ?? all[0];
  const normal = { writer: usual(writers, f.ai.writer)?.id ?? picked.writer, voice: usual(voices, f.audio.voice)?.id ?? picked.voice };
  const quick: AppModels["quick"] = {
    fast: { writer: byPrice[0]?.id ?? picked.writer, voice: free?.id ?? normal.voice },
    balanced: normal,
    best: { writer: byPrice.at(-1)?.id ?? picked.writer, voice: normal.voice },
  };
  const voice = picked.voice.split("/")[0]!;
  const warning = ENGLISH_HINDI.includes(voice) && !["en", "hi", "hinglish"].includes(language.code) ? `This voice does not speak ${language.name}. Pick another voice.` : null;
  const strip = (all: (AppModel & { out: number })[]) => all.map(({ id, label }) => ({ id, label }));
  return { writers: strip(writers), voices: strip(voices), picked, quick, mix: quickOf(quick, picked), warning };
}

export const quickOf = (quick: AppModels["quick"], picked: Picked): ModelQuick | null =>
  (["balanced", "fast", "best"] as const).find((k) => quick[k].writer === picked.writer && quick[k].voice === picked.voice) ?? null;
