// Loads prompts/<name>.md and fills its {{placeholders}}.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "./schemas.ts";
import { LANGUAGES, languageRule, type Language } from "./settings.ts";
import { cfg, ROOT } from "./store.ts";

export type PromptVars = Record<string, string | number>;
type ChannelProfile = Pick<Config, "channel" | "handle" | "niche" | "description" | "audience" | "language">;

/** Tests pass their own folder and channel profile. */
export function createPrompts(dir: string, profile: () => ChannelProfile) {
  function fill(name: string, value: (key: string) => string | number | undefined): string {
    const path = join(dir, `${name}.md`);
    if (!existsSync(path)) throw new Error(`Prompt file missing: ${path}`);
    const missing = new Set<string>();
    // One pass, so "{{...}}" inside a value (a video title, say) is left alone.
    const text = readFileSync(path, "utf8")
      .replace(/\r\n/g, "\n")
      .replace(/\{\{([^{}]*)\}\}/g, (_match, raw: string) => {
        const key = raw.trim();
        const v = value(key);
        if (v === undefined) missing.add(key);
        return String(v);
      });
    if (missing.size > 0)
      throw new Error(`${path} has no value for: ${[...missing].map((k) => `{{${k}}}`).join(", ")}`);
    return text.trim();
  }

  const lookup = (vars: PromptVars) => (key: string) => (Object.hasOwn(vars, key) ? vars[key] : undefined);

  function channelProfile(language: Language): string {
    const { channel, handle, niche, description, audience } = profile();
    return fill("_channel", lookup({ channel, handle, niche, description, audience, language_rule: languageRule(language) }));
  }

  /**
   * {{channel_profile}} is always available; every other placeholder must be in `vars`.
   * `vars.language` (the run's pinned language) overrides the configured one in the profile.
   */
  return function prompt(name: string, vars: PromptVars = {}): string {
    const own = lookup(vars);
    const asked = vars.language;
    const language = (LANGUAGES as readonly unknown[]).includes(asked) ? (asked as Language) : profile().language;
    return fill(name, (key) => (key === "channel_profile" ? channelProfile(language) : own(key)));
  };
}

export const prompt = createPrompts(join(ROOT, "prompts"), cfg);
