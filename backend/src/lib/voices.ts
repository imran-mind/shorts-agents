// The voice engines and cloned-voice providers (E18). No imports: the config schema, settings and the video build share it.

/** Every voice engine (`video.engine`). */
export const VOICE_ENGINE_IDS = ["kokoro", "google", "fish", "sarvam"] as const;
export type VoiceEngineId = (typeof VOICE_ENGINE_IDS)[number];

/** The engines that speak with the user's own cloned voice. */
export const CLONE_PROVIDERS = ["fish", "sarvam"] as const;
export type CloneProvider = (typeof CLONE_PROVIDERS)[number];
export const isCloneProvider = (v: unknown): v is CloneProvider => (CLONE_PROVIDERS as readonly unknown[]).includes(v);

/** Fish Audio's models (its `model` header). The free s2.1-pro-free offer ended on 31 Aug 2026; s3-pro-free replaced it. */
export const FISH_MODEL_IDS = ["s3-pro-free", "s2.1-pro", "s3-pro"] as const;
export type FishModelId = (typeof FISH_MODEL_IDS)[number];
export const FISH_MODELS: readonly { id: FishModelId; label: string }[] = [
  { id: "s3-pro-free", label: "S3 Pro Free · free (fair use)" },
  { id: "s2.1-pro", label: "S2.1 Pro · paid, about $15 per million characters" },
  { id: "s3-pro", label: "S3 Pro · paid, about $15 per million characters" },
];

/** Each provider's key name and the label the dashboard shows. */
export const CLONE_KEYS: Record<CloneProvider, { key: "FISH_AUDIO_API_KEY" | "SARVAM_API_KEY"; label: string }> = {
  fish: { key: "FISH_AUDIO_API_KEY", label: "Fish Audio" },
  sarvam: { key: "SARVAM_API_KEY", label: "Sarvam" },
};

/** A recording for cloning: how long it may be, in seconds, and the most bytes the API takes. */
export const CLONE_MIN_SECONDS = 20;
export const CLONE_MAX_SECONDS = 120;
export const CLONE_MAX_BYTES = 8 * 1024 * 1024;
/** Sarvam recommends a 10–15 s reference: it gets the first 15 s. */
export const SARVAM_CLONE_SECONDS = 15;

/**
 * What the user reads aloud to clone their voice (about 40 s at a calm pace), by video language. Varied sounds,
 * numbers, a question and an exclamation, so the clone hears how the user really talks. Also sent to Fish Audio as
 * the transcript, so it never has to guess the words.
 */
export const CLONE_PARAGRAPHS = {
  english:
    "Hi, this is my own voice, and I'm recording it so my videos can sound like me. " +
    "Every morning I make a cup of coffee, open my laptop, and look at what broke overnight. " +
    "Sometimes it's a quick fix; sometimes it takes the whole afternoon. " +
    "Have you ever wondered why a simple request can take three seconds instead of thirty milliseconds? " +
    "The answer is usually hiding in plain sight: a slow query, a missing cache, or a server far away. " +
    "Today I'll explain it step by step, with real numbers and clear examples. " +
    "Let's keep it simple, honest, and useful. Thanks for listening!",
  hinglish:
    "Hi, yeh meri apni awaaz hai, aur main ise record kar raha hoon taaki meri videos bilkul mere jaisi lagein. " +
    "Har subah main chai banata hoon, laptop kholta hoon, aur dekhta hoon ki raat mein kya toot gaya. " +
    "Kabhi kabhi fix paanch minute ka hota hai, aur kabhi poori dopahar nikal jaati hai. " +
    "Kya aapne kabhi socha hai ki ek simple request teen second kyun leti hai, tees millisecond kyun nahi? " +
    "Jawab aksar saamne hi hota hai: ek slow query, ek missing cache, ya bahut door ka server. " +
    "Aaj main yeh step by step samjhaunga, real numbers aur clear examples ke saath. " +
    "Simple rakhenge, sach bolenge, aur kaam ki baat karenge. Sunne ke liye shukriya!",
} as const;
