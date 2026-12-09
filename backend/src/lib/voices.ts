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

/** S18.6: the voice value meaning "my cloned voice" (in `video.sarvamVoice` / `sarvamHinglishVoice` and the preview). */
export const CLONE = "clone";

/** S18.6: Sarvam's model for its built-in voices (`POST /text-to-speech`); its voices don't work on other models. */
export const SARVAM_MODEL = "bulbul:v4-flash";

const ids = (s: string) => s.trim().split(/\s+/);
/**
 * Sarvam's built-in voices on bulbul:v4-flash, from its docs (2026-12-09; there is no API that lists them), by video
 * language: English videos get the English (India) voices; Hinglish videos the Hindi–English mixed ones, then Hindi.
 * Each id is `<name>_<language>_<style>`.
 */
export const SARVAM_VOICES = {
  english: ids(`
    shubh_en_narration shubh_en_narration_gentle shubh_en_audiobook shubh_en_ads shubh_en_numbers shubh_en_recovery shubh_en_sports
    aditi_en_stories aparna_en_companion aparna_en_edtech ashwin_en_sports ashwin_en_sports_energetic chandrika_en_stories
    dev_en_recovery dev_en_conversational deven_en_conversation ishita_en_customer ishita_en_medical ishita_en_numbers ishita_en_social
    ishita_en_stories kalpit_en_edtech nachiket_en_ads neha_en_customer neha_en_latenight nupur_en_kids ojas_en_social ritu_en_edtech
    ritu_en_latenight ritu_en_medical ritu_en_reels rohan_en_recovery roopa_en_conversational rustom_en_suspense sanchita_en_companion
    sanchita_en_insurance sanchita_en_recovery sanchita_en_market sanchita_en_social shabana_en_edtech shalini_en_companion
    shalini_en_customer simran_en_narration simran_en_automobile simran_en_conversation simran_en_customer simran_en_edtech
    simran_en_edtech_bot simran_en_sales simran_en_recovery simran_en_ads simran_en_therapist sunny_en_social varun_en_ads
    varun_en_suspense zarina_en_conversation amelia_en_conversational sophia_en_conversational girish_en_documentary
    girish_en_devotional payal_en_edtech sarang_en_narration`),
  hinglish: ids(`
    shubh_enhi_ads shubh_enhi_companion shubh_enhi_banking ishita_enhi_companion ishita_enhi_customer ishita_enhi_customer_expressive
    sanchita_enhi_companion shalini_enhi_companion shalini_enhi_customer simran_enhi_companion simran_enhi_customer
    simran_enhi_banking_expressive sunny_enhi_customer
    aayan_hi_conversational amit_hi_conversational ashutosh_hi_conversational kabir_hi_conversational kavya_hi_conversational
    manan_hi_conversational rahul_hi_conversational sumit_hi_conversational aditya_hi_conversational aditya_hi_sales anand_hi_documentary
    anand_hi_news aparna_hi_customer aparna_hi_kyc ashok_hi_character ashok_hi_news chhavi_hi_kids ishita_hi_ads ishita_hi_edtech
    ishita_hi_banking ishita_hi_ads_informal ishita_hi_devotional ishita_hi_numbers ishita_hi_social kunal_hi_kids mahesh_hi_documentary
    mani_hi_devotional mani_hi_conversational mohit_hi_conversational nachiket_hi_devotional priya_hi_recovery ratan_hi_latenight
    ratan_hi_customer_expressive ratan_hi_documentary ratan_hi_devotional ratan_hi_recovery ratan_hi_social ratan_hi_sports
    ratan_hi_latenight_warm rehan_hi_social ritu_hi_customer_utility ritu_hi_kids ritu_hi_conversation ritu_hi_customer ritu_hi_edtech
    ritu_hi_ads_formal ritu_hi_banking ritu_hi_ads_informal ritu_hi_insurance ritu_hi_edtech_bot ritu_hi_medical ritu_hi_sales
    ritu_hi_reels ritu_hi_social ritu_hi_customer_warm ritu_hi_social_lively roopa_hi_companion roopa_hi_narration roopa_hi_recovery
    roopa_hi_market roopa_hi_conversational sanchita_hi_assistant sanchita_hi_edtech sanchita_hi_banking sanchita_hi_feedback
    sanchita_hi_ads_formal sanchita_hi_ads_informal sanchita_hi_interview sanchita_hi_romantic sanchita_hi_market sanchita_hi_social
    sanchita_hi_kyc sarika_hi_conversation shalini_hi_companion shalini_hi_social shreya_hi_conversational shreya_hi_news
    shruti_hi_edtech shubh_hi_customer shubh_hi_ecomm shubh_hi_stories_mixed shubh_hi_devotional shubh_hi_ads shubh_hi_recovery
    shubh_hi_stories_dramatic simran_hi_assistant simran_hi_narration simran_hi_automobile simran_hi_conversation
    simran_hi_news_breaking simran_hi_social_energetic simran_hi_social_excited simran_hi_latenight simran_hi_news simran_hi_recovery
    simran_hi_sales suchitra_hi_ecomm suhani_hi_social sunny_hi_ads sunny_hi_reels tarun_hi_conversational tarun_hi_sales
    chaitra_hi_customer shilpa_hi_narration tanya_hi_narration aarti_hi_customer advait_hi_character aryaman_hi_ads chirag_hi_social
    girish_hi_devotional mukul_hi_ads mukul_hi_suspense suman_hi_companion vaibhav_hi_social vandana_hi_ecomm vipul_hi_social`),
} as const satisfies Record<"english" | "hinglish", readonly string[]>;

/** The Sarvam voice a video starts with, by language. */
export const SARVAM_DEFAULT = { english: "shubh_en_narration", hinglish: "shubh_enhi_ads" } as const;

/** A Sarvam voice choice for a language: one of its built-in voices, or the user's clone. */
export function isSarvamVoice(language: "english" | "hinglish", v: unknown): boolean {
  return v === CLONE || (SARVAM_VOICES[language] as readonly unknown[]).includes(v);
}

/** The sentence a voice sample reads (S18.6): short, so a sample costs a fraction of a cent. */
export const PREVIEW_LINES = {
  english: "Here's how your Shorts will sound: one clear idea, explained in under a minute.",
  hinglish: "Aapke Shorts aise sunai denge: ek clear idea, ek minute se bhi kam mein.",
} as const;
