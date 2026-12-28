// E45 S45.5 (#159): the new app's settings, kept in the config's `app` field. What isn't saved there is a default;
// someone who already set up a channel keeps their topics, audience, language and video choices.
import { z } from "zod";
import type { AppSettings, AppSettingsView } from "../api/types.ts";
import type { Config } from "./schemas.ts";

export const POST_LANGUAGES = [
  ["ar", "Arabic"], ["zh", "Chinese"], ["nl", "Dutch"], ["en", "English"], ["fr", "French"], ["de", "German"], ["hi", "Hindi"], ["hinglish", "Hinglish"], ["id", "Indonesian"], ["it", "Italian"],
  ["ja", "Japanese"], ["ko", "Korean"], ["pl", "Polish"], ["pt", "Portuguese"], ["ru", "Russian"], ["es", "Spanish"], ["th", "Thai"], ["tr", "Turkish"], ["vi", "Vietnamese"],
] as const;
const codes = POST_LANGUAGES.map(([c]) => c) as [string, ...string[]];

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "a time looks like 18:30");
const zone = z.string().max(60).refine((z_) => {
  if (z_ === "auto") return true;
  try {
    new Intl.DateTimeFormat("en", { timeZone: z_ });
    return true;
  } catch {
    return false;
  }
}, "unknown time zone");

/** Every field optional: a save changes only what it sends. */
export const appSettingsInputSchema = z
  .strictObject({
    topics: z.array(z.string().trim().min(1).max(60)).max(10),
    audience: z.string().max(200),
    postLanguage: z.enum(codes),
    tone: z.array(z.string().trim().min(1).max(20)).max(5, "At most 5 tone words"),
    appLanguage: z.enum(["en", "es", "hi"]),
    name: z.string().max(80),
    timeZone: zone,
    clock: z.enum(["12", "24"]),
    usualTimes: z.array(time).min(1).max(6),
    plan: z.strictObject({ days: z.array(z.enum(DAYS)).max(7), time }),
    video: z.strictObject({ seconds: z.int().min(10).max(170), aspect: z.enum(["9:16", "16:9"]), editStyle: z.string().max(20), captions: z.string().max(20), theme: z.string().max(40), platforms: z.array(z.enum(["youtube", "instagram", "linkedin", "x"])).max(4) }),
    alerts: z.strictObject({ ready: z.boolean(), posted: z.boolean(), weekly: z.boolean(), reminders: z.boolean() }),
    welcomed: z.boolean(),
  })
  .partial();

/** The post language nearest the browser's ("pt-BR" → "pt"), else English. */
export const languageFor = (browser: string | null | undefined): string => {
  const c = (browser ?? "").toLowerCase().split("-")[0]!;
  return codes.includes(c) ? c : "en";
};

export function appSettings(cfg: Config, browser?: string | null): AppSettings {
  // A new user's config is a copy of the owner's with the channel fields blanked (users.ts): nothing there is theirs.
  const old = !!(cfg.niche || cfg.audience);
  const defaults: AppSettings = {
    topics: old ? cfg.niche.split(",").map((t) => t.trim().slice(0, 60)).filter(Boolean).slice(0, 10) : [],
    audience: cfg.audience.slice(0, 200),
    postLanguage: old ? (cfg.language === "hinglish" ? "hinglish" : "en") : languageFor(browser),
    tone: ["Friendly", "Simple", "Short"],
    appLanguage: "en",
    name: "",
    timeZone: "auto",
    clock: "12",
    usualTimes: ["09:00", "13:00", "19:00"],
    plan: { days: [...DAYS], time: "19:00" },
    video: {
      seconds: old ? cfg.script.targetSeconds : 60,
      aspect: old && cfg.video.layout === "desktop" ? "16:9" : "9:16",
      editStyle: old ? cfg.video.editStyle : "clean",
      captions: (old && cfg.video.captionStyle) || "box",
      theme: cfg.styles[0]!.name,
      platforms: ["youtube", "instagram"],
    },
    alerts: { ready: true, posted: false, weekly: true, reminders: true },
    welcomed: false,
  };
  return { ...defaults, ...cfg.app, alerts: { ...defaults.alerts, ...cfg.app?.alerts } };
}

export const settingsView = (cfg: Config, browser?: string | null): AppSettingsView => ({ settings: appSettings(cfg, browser), languages: POST_LANGUAGES.map(([code, name]) => ({ code, name })) });
