// The owner's profile settings (video language and length) and the values each run was made with.
import { z } from "zod";
import type { Config } from "./schemas.ts";
import { scriptShape, type ScriptShape } from "./scriptCheck.ts";

export type Language = Config["language"];
export const LANGUAGES = ["english", "hinglish"] as const satisfies readonly Language[];
/** The video lengths the dashboard offers, in seconds. */
export const LENGTH_PRESETS = [10, 15, 20, 30, 45, 55, 60, 75, 90, 120, 150, 170] as const;

/** What the dashboard may change (both optional; at least one). */
export const settingsInputSchema = z
  .strictObject({
    language: z.enum(LANGUAGES).optional(),
    targetSeconds: z
      .int()
      .refine((s) => (LENGTH_PRESETS as readonly number[]).includes(s), { message: `pick one of ${LENGTH_PRESETS.join(", ")} seconds` })
      .optional(),
  })
  .refine((v) => v.language !== undefined || v.targetSeconds !== undefined, { message: "nothing to change" });
export type SettingsInput = z.infer<typeof settingsInputSchema>;

const pinnedSchema = z.object({ language: z.enum(LANGUAGES), targetSeconds: z.int().min(10).max(170) });
export type RunSettings = z.infer<typeof pinnedSchema>;

/** Scripts written before these settings existed: English, 12–16 lines, 170–210 words. */
export const LEGACY_SHAPE: ScriptShape = { minWords: 170, maxWords: 210, minLines: 12, maxLines: 16, twistLine: 9 };

type RunLike = Record<string, unknown>;

/** The script step pins today's settings on the run, so later steps and edits use the same ones. */
export function pinSettings(run: RunLike, cfg: Pick<Config, "language" | "script">): RunSettings {
  const settings = { language: cfg.language, targetSeconds: cfg.script.targetSeconds };
  run.settings = settings;
  return settings;
}

/** The language and script shape a run was made with: pinned, legacy (an older script), or today's config. */
export function settingsOf(run: RunLike, cfg: Pick<Config, "language" | "script">): { language: Language; shape: ScriptShape; legacy: boolean } {
  const pinned = pinnedSchema.safeParse(run.settings);
  if (pinned.success) return { language: pinned.data.language, shape: scriptShape(pinned.data.targetSeconds, cfg.script.wordsPerSecond[pinned.data.language]), legacy: false };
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

/** Applies dashboard settings to the parsed config.json (only `language` and `script.targetSeconds`). */
export function applySettings(raw: Record<string, unknown>, input: SettingsInput): void {
  if (input.language) raw.language = input.language;
  if (input.targetSeconds !== undefined) raw.script = { ...(raw.script as object), targetSeconds: input.targetSeconds };
}
