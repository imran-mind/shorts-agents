// Each user's own keys (E14: their Telegram bot), encrypted at rest with AES-256-GCM. The key comes from SECRETS_KEY
// in backend/.env (any random string of 32+ characters); without it, users can't save keys.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** The names a user may save (their values go into that user's job environment). */
// E21: GEMINI_API_KEY too (a user's own in keys mode "own"; the site's in "platform").
export const USER_SECRET_NAMES = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "YT_CLIENT_ID", "YT_CLIENT_SECRET", "YT_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GOOGLE_TTS_API_KEY", "FISH_AUDIO_API_KEY", "SARVAM_API_KEY", "GEMINI_API_KEY", "FAL_KEY"] as const;
/** The names before the Google voice became a user key: what an older "copied from .env" record covered. */
// A fixed list (E18): names added later (the Google voice, Fish Audio, Sarvam) are copied from .env once, even for older records.
export const IMPORTED_BEFORE_VOICE: readonly UserSecretName[] = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "YT_CLIENT_ID", "YT_CLIENT_SECRET", "YT_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"];
/** E16: a user other than the owner uses only their own keys: the owner's .env values of these never reach their jobs. */
export const OWN_ONLY_NAMES = USER_SECRET_NAMES;
/** Telegram, removed together. */
export const PRIVATE_SECRET_NAMES = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"] as const;
/** E16: the AI keys. */
export const AI_SECRET_NAMES = ["ANTHROPIC_API_KEY", "OPENAI_API_KEY"] as const;
/** A user's own Google app (S14.9): with them, Connect YouTube, uploads and research use the user's project and quota. */
export const GOOGLE_SECRET_NAMES = ["YT_CLIENT_ID", "YT_CLIENT_SECRET", "YT_API_KEY"] as const;
/**
 * E19: the site's own YouTube app (server settings in .env, never a user's saved key): used by every user who hasn't
 * saved their own. Jobs get them as YT_* (envFor); the SHARED_* names themselves never reach a job, Claude or a page.
 */
export const SHARED_YT_NAMES = { YT_CLIENT_ID: "SHARED_YT_CLIENT_ID", YT_CLIENT_SECRET: "SHARED_YT_CLIENT_SECRET", YT_API_KEY: "SHARED_YT_API_KEY" } as const;
export type YouTubeApp = "shared" | "own" | null;

/** Whether the site has a shared YouTube app (both OAuth values set). */
export function hasSharedYouTube(env: NodeJS.ProcessEnv): boolean {
  return !!env.SHARED_YT_CLIENT_ID?.trim() && !!env.SHARED_YT_CLIENT_SECRET?.trim();
}
export type UserSecretName = (typeof USER_SECRET_NAMES)[number];

export interface SecretBox {
  seal(plain: string): string;
  open(sealed: string): string;
}

/** The box for SECRETS_KEY, or null when it isn't set. A short key is refused. */
export function secretBox(env: { SECRETS_KEY?: string }): SecretBox | null {
  const raw = env.SECRETS_KEY?.trim() ?? "";
  if (!raw) return null;
  if (raw.length < 32) throw new Error("SECRETS_KEY in backend/.env must be at least 32 characters (make one with: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\")");
  const key = createHash("sha256").update(raw).digest();
  return {
    seal(plain) {
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, iv);
      const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
      return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${body.toString("base64url")}`;
    },
    open(sealed) {
      const [v, iv, tag, body] = sealed.split(".");
      if (v !== "v1" || !iv || !tag || body === undefined) throw new Error("a saved key isn't in the expected format");
      const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
      d.setAuthTag(Buffer.from(tag, "base64url"));
      try {
        return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
      } catch {
        throw new Error("a saved key can't be decrypted: was SECRETS_KEY in backend/.env changed?");
      }
    },
  };
}

/** Checks a value before it is saved; returns an error to show, or null. */
export function checkSecret(name: UserSecretName, value: string): string | null {
  if (name === "TELEGRAM_BOT_TOKEN" && !/^\d{5,15}:[A-Za-z0-9_-]{30,50}$/.test(value)) return "That doesn't look like a bot token from @BotFather (digits, a colon, then about 35 letters)";
  if (name === "TELEGRAM_CHAT_ID" && !/^-?\d{3,20}$/.test(value)) return "The chat id is a number, like 123456789";
  if (name === "YT_CLIENT_ID" && !/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(value)) return "The client ID ends with .apps.googleusercontent.com (Google Cloud → Credentials → your OAuth client)";
  if (name === "YT_CLIENT_SECRET" && !/^[A-Za-z0-9_-]{20,64}$/.test(value)) return "The client secret is about 35 letters and digits, usually starting GOCSPX- (Google Cloud → Credentials → your OAuth client)";
  if (name === "YT_API_KEY" && !/^AIza[0-9A-Za-z_-]{35}$/.test(value)) return "The API key starts with AIza and has 39 characters (Google Cloud → Credentials → API key)";
  if (name === "GOOGLE_TTS_API_KEY" && !/^AIza[0-9A-Za-z_-]{35}$/.test(value)) return "The Text-to-Speech API key starts with AIza and has 39 characters (Google Cloud → Credentials → API key, with the Cloud Text-to-Speech API enabled)";
  if (name === "ANTHROPIC_API_KEY" && !/^sk-ant-[A-Za-z0-9_-]{20,200}$/.test(value)) return "A Claude API key starts with sk-ant- (console.anthropic.com → API keys)";
  if (name === "OPENAI_API_KEY" && (!/^sk-[A-Za-z0-9_-]{20,200}$/.test(value) || value.startsWith("sk-ant-"))) return "An OpenAI API key starts with sk- (platform.openai.com → API keys)";
  // E18: neither provider documents a key format; only a plain token is accepted.
  if (name === "FISH_AUDIO_API_KEY" && !/^[A-Za-z0-9_.-]{20,200}$/.test(value)) return "That doesn't look like a Fish Audio API key (fish.audio → API keys: letters and digits, no spaces)";
  if (name === "SARVAM_API_KEY" && !/^[A-Za-z0-9_.-]{20,200}$/.test(value)) return "That doesn't look like a Sarvam API key (dashboard.sarvam.ai → API keys: letters and digits, no spaces)";
  if (name === "GEMINI_API_KEY" && !/^AIza[0-9A-Za-z_-]{30,}$/.test(value)) return "A Gemini API key starts with AIza (aistudio.google.com → Get API key)";
  if (name === "FAL_KEY" && !/^[A-Za-z0-9_.:-]{20,300}$/.test(value)) return "That doesn't look like a fal.ai key (fal.ai/dashboard/keys: copy the whole key, with its colon)";
  return null;
}
